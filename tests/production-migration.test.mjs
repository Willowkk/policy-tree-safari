import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { applyOperation, emptyState, validateState } from '../src/lib/policy/domain.ts';
import { LocalPolicyStore } from '../src/lib/policy/local-store.ts';

const KEY = 'policy-tree:local:v1';
const NOW = '2026-10-26T04:00:00.000Z';
const plain = value => JSON.parse(JSON.stringify(value));
let sequence = 0;
function oldState() {
  let state = emptyState('zh');
  function op(type, id, at, payload = {}) {
    state = applyOperation(state, { id: 'fixture-operation-' + (++sequence), type, policyId: id, at, payload }, at);
  }
  op('save', 'old-returned', '2026-10-15T01:00:00.000Z', { name: '旧轮次', rule: '旧轮次完整正文。', status: 'ready' });
  op('choose', 'old-returned', '2026-10-15T01:01:00.000Z');
  op('activate', 'old-returned', '2026-10-15T01:02:00.000Z', { parentId: null });
  op('violate', 'old-returned', '2026-10-18T01:00:00.000Z', { note: '旧轮次违反情况。' });
  op('reflect', 'old-returned', '2026-10-18T02:00:00.000Z', { note: '旧轮次完整复盘。' });
  op('save', 'parent', '2026-10-19T01:00:00.000Z', { name: '父节点', rule: '父节点正文。', status: 'ready' });
  op('choose', 'parent', '2026-10-19T01:01:00.000Z');
  op('activate', 'parent', '2026-10-19T01:02:00.000Z', { parentId: null });
  op('save', 'child', '2026-10-20T01:00:00.000Z', { name: '子节点', rule: '子节点原正文。', status: 'ready' });
  op('choose', 'child', '2026-10-20T01:01:00.000Z');
  op('activate', 'child', '2026-10-20T01:02:00.000Z', { parentId: 'parent' });
  op('editRule', 'child', '2026-10-21T01:00:00.000Z', { rule: '子节点改后的完整正文。' });
  op('reflect', 'child', '2026-10-21T02:00:00.000Z', { note: '完整复盘不能丢。' });
  op('save', 'ready', '2026-10-22T01:00:00.000Z', { name: '候选', rule: '候选自由规则。', status: 'ready' });
  op('save', 'draft', '2026-10-22T02:00:00.000Z', { name: '未完成草稿', rule: '', status: 'draft' });
  op('save', 'trial', '2026-10-23T01:00:00.000Z', { name: '已选尝试', rule: '尝试完整正文。', status: 'ready' });
  op('choose', 'trial', '2026-10-23T01:01:00.000Z');
  state.seats = [{ id: 'seat-desk', name: '书桌', rule: '只做决定好的事。', task: '读书', main: { count: 12, generation: 1 }, aux: { count: 2, generation: 1 }, cases: [], records: [] }];
  return validateState(state);
}
function setup({ version = 2, savedAt = '2026-10-23T02:00:00.000Z', permission = true } = {}) {
  const context = { window: {}, Date, Intl, JSON, TextEncoder, Set, Map, Error };
  vm.createContext(context);
  for (const name of ['preview-ledger.js', 'preview-backup.js', 'preview-store.js', 'production-migration.js']) {
    const production = new URL('../public/app/' + name, import.meta.url);
    const source = existsSync(production) ? production : new URL('../../previews/growth-observations/' + name, import.meta.url);
    vm.runInContext(readFileSync(source, 'utf8'), context);
  }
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
    assert.throws(() => validateState(stored), /backup|snapshot/i);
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

test('a still-open released store refuses to write after envelope migration', async () => {
  const f = setup(), upgraded = f.create(); assert.equal(upgraded.load().ok, true);
  const raw = f.values.get(KEY); let writes = 0;
  const oldClient = new LocalPolicyStore({ storage: { getItem: key => f.values.get(key) ?? null, setItem(key, value) { writes++; f.values.set(key, value); } }, now: () => NOW, id: () => 'stale-old-tab-save' });
  oldClient.reload(); assert.equal(oldClient.getSnapshot().storageError, 'corrupt');
  assert.equal(await oldClient.submit('save', 'stale-new', { name: 'stale', rule: 'must not save', status: 'ready' }), false);
  assert.equal(writes, 0); assert.equal(f.values.get(KEY), raw);
});
