import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { load } from './helpers/scripts.mjs';

const key = 'policy-tree:local:v1';
const beforeMidnight = '2026-10-26T04:00:00.000Z';
const afterMidnight = '2026-10-26T16:00:00.000Z';
const app = new URL('../public/app/', import.meta.url);
// Frozen output of the retired React model, kept as bytes so the envelope tests
// never depend on an implementation that no longer ships.
const emptyState = () => JSON.parse(readFileSync(new URL('./fixtures/legacy/empty-state.json', import.meta.url), 'utf8'));
const fixture = name => readFileSync(new URL(`./fixtures/growth-audit/${name}.json`, import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function setup() {
  const context = vm.createContext({ window: {}, Date, Intl, JSON, TextEncoder, Set, Map, Error });
  load(context, ['preview-ledger.js', 'preview-backup.js', 'preview-store.js', 'production-migration.js', 'shell/master-envelope.js']);
  const { PreviewBackup: backup, PreviewLedger: ledger, PreviewMigration: migration, PreviewStore: store, CvpMasterEnvelope: master } = context.window;
  let writable = false;
  let quotaExceeded = false;
  let now = beforeMidnight;
  const values = new Map();
  const writes = [];
  const storage = {
    getItem: name => values.get(name) ?? null,
    setItem(name, value) {
      if (quotaExceeded) throw new Error('QuotaExceeded');
      writes.push(name);
      values.set(name, value);
    },
  };
  function createStore(options = {}) {
    return store.create({
      storage, key,
      initial: () => { throw new Error('Existing data must never be replaced with a seed'); },
      validate: backup.validate, settle: ledger.settle,
      now: () => now, canWrite: () => writable, codec: master.localCodec,
      ...options,
    });
  }
  return {
    backup, ledger, migration, master, values, writes, createStore,
    allowWrite(value) { writable = value; },
    failWrite(value) { quotaExceeded = value; },
    setNow(value) { now = value; },
  };
}

function localV3(state) {
  return JSON.stringify({ format: 'policy-tree-growth-local', version: 3, revision: 23, savedAt: beforeMidnight, state });
}

test('Master Envelope v4 carries the complete released Policy Tree v3 backup verbatim', () => {
  const { backup, master } = setup();
  const v3 = backup.serialize(backup.parse(fixture('after-missed-maintenance')));
  const legacy = master.parse(v3);
  assert.equal(legacy.migrated, true);
  assert.deepEqual(plain(legacy.payload.policy_tree), JSON.parse(v3));
  const serialized = master.serialize(legacy.payload, afterMidnight);
  assert.deepEqual(JSON.parse(serialized), {
    envelope_version: 4, app: 'cvp_kits_suite', exported_at: afterMidnight,
    active_kits: ['policy_tree'], payload: plain(legacy.payload),
  });
  const current = master.parse(serialized);
  assert.equal(current.migrated, false);
  assert.deepEqual(plain(current.payload), plain(legacy.payload));
});

test('Master Envelope validates format, timestamp and exact active kit membership', () => {
  const { backup, master } = setup();
  const payload = master.parse(backup.serialize(backup.parse(fixture('before-missed-maintenance')))).payload;
  const original = JSON.parse(master.serialize(payload, beforeMidnight));
  for (const patch of [
    { envelope_version: 5 },
    { app: 'other' },
    { exported_at: '2026-02-30T12:00:00.000Z' },
    { exported_at: '2026-10-26' },
    { active_kits: ['policy_tree', 'policy_tree'] },
    { active_kits: ['other'] },
    { payload: { ...original.payload, other: {} } },
    { payload: [] },
    { revision: -1 },
  ]) {
    assert.throws(() => master.parse(JSON.stringify({ ...original, ...patch })), /CVP Kits/);
  }
});

test('Legacy exports and raw local v3 backups still restore as Policy Tree v3 payloads', () => {
  const { backup, master } = setup();
  const legacy = fixture('after-missed-maintenance');
  const state = backup.parse(legacy);
  for (const content of [legacy, localV3(state), JSON.stringify(emptyState())]) {
    const result = master.parse(content);
    const payload = result.payload.policy_tree;
    assert.equal(result.migrated, true);
    assert.equal(payload.version, 3);
    assert.doesNotThrow(() => backup.parse(JSON.stringify(payload)));
  }
  assert.deepEqual(plain(master.parse(localV3(state)).payload.policy_tree), JSON.parse(backup.serialize(state)));
});

test('Same-key local v3 migration requires the writer and is atomic on quota failure', () => {
  const f = setup();
  const state = f.backup.parse(fixture('before-missed-maintenance'));
  const source = localV3(state);
  f.values.set(key, source);
  const store = f.createStore();
  assert.deepEqual(plain(store.peek().state), plain(state));
  assert.equal(store.load().error.code, 'READ_ONLY');
  assert.deepEqual(f.writes, []);
  assert.equal(f.values.get(key), source);

  f.allowWrite(true);
  f.failWrite(true);
  assert.equal(store.load().error.code, 'STORAGE_WRITE_FAILED');
  assert.equal(f.values.get(key), source);
  assert.deepEqual(plain(store.snapshot()), plain(state));

  f.failWrite(false);
  assert.equal(store.load().ok, true);
  const saved = f.values.get(key);
  assert.deepEqual(f.writes, [key]);
  assert.equal(JSON.parse(saved).revision, 24);
  assert.equal(JSON.parse(saved).envelope_version, 4);
  assert.deepEqual(plain(f.master.parse(saved).payload.policy_tree), JSON.parse(f.backup.serialize(state)));
  assert.deepEqual(plain(f.createStore().load().state), plain(state));

  const old = f.createStore({ codec: undefined, decodeLegacy: f.migration.decode });
  assert.equal(old.load().error.code, 'STORAGE_CORRUPT');
  assert.equal(old.transact(value => value).error.code, 'STORAGE_CORRUPT');
  assert.equal(f.values.get(key), saved);
});

test('Older local v1 and v2 migrate through the released decoder and retain the exact original record', () => {
  for (const version of [1, 2]) {
    const f = setup();
    const raw = JSON.stringify({ format: 'policy-tree-local', version, revision: 17, savedAt: beforeMidnight, state: emptyState('zh') });
    f.values.set(key, raw);
    f.allowWrite(true);
    const result = f.createStore().load();
    assert.equal(result.ok, true, result.error?.message);
    const saved = JSON.parse(f.values.get(key));
    assert.equal(saved.revision, 18);
    assert.equal(saved.payload.policy_tree.localMigration.originalRecord, raw);
    assert.equal(saved.payload.policy_tree.localMigration.sourceVersion, version);
    assert.deepEqual(f.writes, [key]);
  }
});

test('V4 round-trip and stale v3 import preserve local terminal evidence across reopen', () => {
  const f = setup();
  const active = f.backup.parse(fixture('before-missed-maintenance'));
  const stale = f.backup.serialize(active);
  f.values.set(key, localV3(active));
  f.allowWrite(true);
  f.setNow(afterMidnight);
  const store = f.createStore();
  const settled = store.load();
  assert.equal(settled.ok, true, settled.error?.message);
  assert.equal(settled.state.nodes.length, 0);
  assert.deepEqual(f.writes, [key]);
  const { payload } = f.master.parse(stale);
  const incoming = f.backup.parse(JSON.stringify(payload.policy_tree));
  const imported = store.transact((state, at) => f.ledger.settle(f.backup.merge(state, incoming), at));
  assert.equal(imported.ok, true, imported.error?.message);
  assert.deepEqual(plain(imported.state.closedRounds), plain(settled.state.closedRounds));
  assert.deepEqual(plain(imported.state.archived), plain(settled.state.archived));
  const reopened = f.createStore().load();
  assert.equal(reopened.state.nodes.length, 0);
  assert.equal(reopened.state.archived.length, settled.state.archived.length);
});
