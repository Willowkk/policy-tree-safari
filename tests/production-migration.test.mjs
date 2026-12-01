import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { load } from './helpers/scripts.mjs';

const KEY = 'policy-tree:local:v1';
const NOW = '2026-10-26T04:00:00.000Z';
const plain = value => JSON.parse(JSON.stringify(value));
// The released React model is gone; this is a frozen copy of the record it produced,
// so the migration keeps being tested against historical bytes instead of a helper.
function oldState() {
  return JSON.parse(readFileSync(new URL('./fixtures/legacy/v2-state.json', import.meta.url), 'utf8'));
}
function setup({ version = 2, savedAt = '2026-10-23T02:00:00.000Z', permission = true } = {}) {
  const context = { window: {}, Date, Intl, JSON, TextEncoder, Set, Map, Error };
  vm.createContext(context);
  load(context, ['preview-ledger.js', 'preview-backup.js', 'preview-store.js', 'production-migration.js']);
  const state = oldState();
  const raw = JSON.stringify({ format: 'policy-tree-local', version, revision: 23, savedAt, state }, null, 2);
  const values = new Map([[KEY, raw]]);
  let broken = false, at = NOW, allowed = permission, calls = 0;
  const { PreviewBackup: B, PreviewLedger: L, PreviewStore: Store, PreviewMigration: M } = context.window;
  const storage = { getItem: key => values.get(key) ?? null, setItem(key, value) { calls++; if (broken) throw new Error('QuotaExceeded'); values.set(key, value); } };
  const create = changes => Store.create({ storage, key: KEY, initial: () => { throw new Error('must not seed examples'); }, validate: B.validate, settle: L.settle, now: () => at, canWrite: () => allowed, decodeLegacy: M.decode, ...changes });
  return { B, L, M, state, raw, values, create, setBroken: value => { broken = value; }, setNow: value => { at = value; }, allow: value => { allowed = value; }, writes: () => calls };
}

test('released envelope versions migrate on the original key with exact raw source, hierarchy, content, histories and seat chains', () => {
  for (const version of [1, 2]) {
    const f = setup({ version }), store = f.create();
    const result = store.load(); assert.equal(result.ok, true, result.error?.message);
    const stored = JSON.parse(f.values.get(KEY));
    assert.equal(stored.format, 'policy-tree-growth-local'); assert.equal(stored.version, 3); assert.equal(stored.revision, 24);
    assert.equal(stored.state.localMigration.originalRecord, f.raw);
    assert.deepEqual(stored.state.legacySource, f.state);
    assert.deepEqual(stored.state.treeHistory, f.state.events);
    assert.equal(stored.state.nodes.find(node => node.id === 'child').parent, 'parent');
    assert.equal(stored.state.nodes.find(node => node.id === 'child').rule, '子节点改后的完整正文。');
    assert.ok(stored.state.nodes.find(node => node.id === 'child').changes.some(item => item.before === '子节点原正文。'));
    assert.equal(stored.state.nodes.find(node => node.id === 'child').reflections[0].note, '完整复盘不能丢。');
    assert.equal(stored.state.archived.length, 1);
    assert.equal(stored.state.archived[0].reflections[0].note, '旧轮次完整复盘。');
    assert.equal(stored.state.seats[0].main.count, 12); assert.equal(stored.state.seats[0].aux.count, 2);
    assert.deepEqual(stored.state.library.map(item => item.status).sort(), ['draft', 'ready', 'trial']);
    assert.equal(stored.state.maintenance.armedOn, '2026-10-26');
    for (const node of stored.state.nodes) { assert.equal(node.days, 0); assert.equal(node.legacyMaintenanceUnknown, true); assert.equal(node.confirmations.length, 0); }
    assert.equal(f.writes(), 1);
    assert.equal(stored.format === 'policy-tree-local' && [1, 2].includes(stored.version), false, 'a released client no longer recognises this record');
  }
});

test('legacy migration write failure leaves original raw record byte-for-byte and can retry safely', () => {
  const f = setup(), store = f.create(); f.setBroken(true);
  const result = store.load(); assert.equal(result.ok, false); assert.equal(result.error.code, 'STORAGE_WRITE_FAILED');
  assert.equal(f.values.get(KEY), f.raw); assert.equal(store.snapshot().localMigration.originalRecord, f.raw);
  f.setBroken(false); assert.equal(store.load().ok, true); assert.equal(JSON.parse(f.values.get(KEY)).version, 3);
});

test('read-only legacy peek does not initialize, settle, migrate-write or invent maintenance evidence', () => {
  const f = setup({ permission: false }), store = f.create();
  assert.equal(store.peek().ok, true); assert.equal(store.snapshot().nodes.length, 2);
  assert.equal(store.load().error.code, 'READ_ONLY'); assert.equal(f.writes(), 0); assert.equal(f.values.get(KEY), f.raw);
  assert.equal(store.transact(() => { throw new Error('must not run'); }).error.code, 'READ_ONLY');
  assert.equal(f.values.get(KEY), f.raw);
});

test('strict maintenance begins on migration day without retroactive failure; future missed day archives all legacy rounds', () => {
  const f = setup(), store = f.create(); assert.equal(store.load().ok, true);
  assert.equal(store.snapshot().nodes.length, 2);
  f.setNow('2026-10-27T04:00:00.000Z'); assert.equal(store.load().ok, true); assert.equal(store.snapshot().nodes.length, 2);
  f.setNow('2026-10-28T04:00:00.000Z'); assert.equal(store.load().ok, true); assert.equal(store.snapshot().nodes.length, 0);
  assert.equal(store.snapshot().archived.length, 3); assert.equal(store.snapshot().localMigration.originalRecord, f.raw);
  const reloaded = f.create(); assert.equal(reloaded.load().ok, true); assert.equal(reloaded.snapshot().nodes.length, 0);
  const oldIncoming = f.B.parse(f.raw);
  const merged = f.B.merge(store.snapshot(), oldIncoming); assert.equal(merged.nodes.length, 0);
  assert.equal(merged.localMigration.originalRecord, f.raw);
});

test('new envelope rejects old client decoding and future unsupported versions never get overwritten', () => {
  const f = setup(), store = f.create(); assert.equal(store.load().ok, true);
  const raw = f.values.get(KEY); const parsed = JSON.parse(raw);
  const oldClientAccepts = parsed.format === 'policy-tree-local' && [1, 2].includes(parsed.version);
  assert.equal(oldClientAccepts, false);
  f.values.set(KEY, JSON.stringify({ ...parsed, version: 99 }));
  const rejected = f.create().load(); assert.equal(rejected.ok, false); assert.equal(JSON.parse(f.values.get(KEY)).version, 99);
});

test('clock reversal or malformed legacy metadata fails closed without any write', () => {
  for (const mutate of [record => { record.revision = -1; }, record => { record.version = 3; }, record => { record.savedAt = '2026-10-27T04:00:00.000Z'; }]) {
    const f = setup(); const record = JSON.parse(f.raw); mutate(record); const changed = JSON.stringify(record); f.values.set(KEY, changed);
    assert.equal(f.create().load().ok, false); assert.equal(f.values.get(KEY), changed); assert.equal(f.writes(), 0);
  }
});

test('complete JSON backup round-trip retains migration original, all history and unknown status', () => {
  const f = setup(), store = f.create(); assert.equal(store.load().ok, true);
  const source = store.snapshot(), restored = f.B.parse(f.B.serialize(source));
  for (const key of ['localMigration', 'legacySource', 'nodes', 'archived', 'treeHistory', 'seats', 'library', 'closedRounds', 'maintenance']) assert.deepEqual(plain(restored[key]), plain(source[key]), key);
});

test('an old-shaped record reappearing on the key is migrated again instead of trusted', () => {
  const f = setup(), upgraded = f.create(); assert.equal(upgraded.load().ok, true);
  const stale = JSON.stringify({ format: 'policy-tree-local', version: 2, revision: 31, savedAt: '2026-10-24T02:00:00.000Z', state: f.state });
  f.values.set(KEY, stale);
  const reloaded = f.create().load();
  assert.equal(reloaded.ok, true);
  const stored = JSON.parse(f.values.get(KEY));
  assert.equal(stored.format, 'policy-tree-growth-local');
  assert.equal(stored.state.localMigration.originalRecord, stale, 'the unexpected record is preserved, not overwritten in place');
});
