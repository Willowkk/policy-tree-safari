import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const script = readFileSync(new URL('../public/app/preview-store.js', import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
function fixture() {
  const context = { window: {}, Date, JSON, Error }; vm.createContext(context); vm.runInContext(script, context);
  const values = new Map(); let broken = false;
  const storage = { getItem: key => values.get(key) ?? null, setItem(key, value) { if (broken) throw new Error('QuotaExceeded'); values.set(key, value); } };
  const options = { storage, key: 'isolated-preview-test', initial: () => ({ nodes: [{ id: 'a' }], archived: [], observations: [], count: 0 }), validate: state => { if (!state || !Array.isArray(state.nodes) || !Array.isArray(state.archived)) throw new Error('invalid'); return plain(state); }, settle: state => plain(state), now: () => '2026-10-26T04:00:00.000Z' };
  const create = changes => context.window.PreviewStore.create({ ...options, ...changes });
  return { values, options, create, setBroken: value => { broken = value; } };
}
test('successful local closure remains ended after creating a new store and reloading', () => {
  const f = fixture(), first = f.create(); assert.equal(first.load().ok, true);
  assert.equal(first.transact(state => { state.archived.push({ ...state.nodes[0], endedAt: '2026-10-25' }); state.nodes = []; return state; }).ok, true);
  const reopened = f.create(); assert.equal(reopened.load().ok, true);
  assert.equal(reopened.snapshot().nodes.length, 0); assert.equal(reopened.snapshot().archived[0].id, 'a');
});
test('failed closure write preserves both raw storage and displayed memory', () => {
  const f = fixture(), store = f.create(); store.load(); const raw = f.values.get(f.options.key), before = plain(store.snapshot()); f.setBroken(true);
  const result = store.transact(state => { state.archived.push(state.nodes[0]); state.nodes = []; return state; });
  assert.equal(result.ok, false); assert.equal(result.error.code, 'STORAGE_WRITE_FAILED');
  assert.equal(f.values.get(f.options.key), raw); assert.deepEqual(plain(store.snapshot()), before);
});
test('settlement is part of the same save, including when the next operation only exports or adds an observation', () => {
  const f = fixture(); const store = f.create({ settle: state => { const next = plain(state); if (next.count === 9 && next.nodes.length) { next.archived.push(...next.nodes); next.nodes = []; } return next; } });
  store.load(); store.transact(state => { state.count = 9; return state; });
  assert.equal(store.transact(state => { state.observations.push({ id: 'new' }); return state; }).ok, true);
  assert.equal(store.snapshot().nodes.length, 0); assert.equal(store.snapshot().archived.length, 1); assert.equal(store.snapshot().observations.length, 1);
});
test('corrupt, unsupported and externally removed saved records never trigger a seed overwrite', () => {
  for (const raw of ['bad json', JSON.stringify({ format: 'other', version: 3 })]) {
    const f = fixture(); f.values.set(f.options.key, raw); const store = f.create(); assert.equal(store.load().ok, false); assert.equal(f.values.get(f.options.key), raw); assert.equal(store.snapshot(), null);
  }
  const f = fixture(), store = f.create(); store.load(); const before = plain(store.snapshot()); f.values.delete(f.options.key);
  assert.equal(store.transact(state => state).error.code, 'STORAGE_REMOVED'); assert.deepEqual(plain(store.snapshot()), before); assert.equal(f.values.has(f.options.key), false);
});
test('a mutation rereads another tab and preserves its newly saved history', () => {
  const f = fixture(), a = f.create(), b = f.create(); a.load(); b.load();
  a.transact(state => { state.observations.push({ id: 'from-a' }); return state; });
  b.transact(state => { state.count++; return state; });
  assert.deepEqual(plain(b.snapshot().observations), [{ id: 'from-a' }]); assert.equal(b.snapshot().count, 1);
});
test('domain validation failure and clock reversal keep the saved record untouched', () => {
  const f = fixture(), store = f.create(); store.load(); const raw = f.values.get(f.options.key);
  assert.equal(store.transact(state => { state.nodes = null; return state; }).ok, false); assert.equal(f.values.get(f.options.key), raw);
  const reversed = f.create({ settle: () => { throw Object.assign(new Error('clock reversed'), { code: 'CLOCK_REVERSED' }); } });
  assert.equal(reversed.load().error.code, 'CLOCK_REVERSED'); assert.equal(f.values.get(f.options.key), raw);
});
test('mandatory settlement remains saved when a stale form or conflicting import is rejected afterwards', () => {
  const f = fixture();
  const store = f.create({ settle: state => { const next = plain(state); if (next.count === 9 && next.nodes.length) { next.archived.push({ ...next.nodes[0], endedAt: '2026-10-25' }); next.nodes = []; } return next; } });
  store.load(); store.transact(state => { state.count = 9; return state; });
  const result = store.transact(() => { throw new Error('the old active node no longer exists'); });
  assert.equal(result.ok, false); assert.equal(result.settled, true); assert.equal(result.state.nodes.length, 0);
  const reopened = f.create(); reopened.load(); assert.equal(reopened.snapshot().nodes.length, 0); assert.equal(reopened.snapshot().archived[0].endedAt, '2026-10-25');
});
test('a failure to save mandatory settlement blocks the following business mutation', () => {
  const f = fixture();
  const store = f.create({ settle: state => { const next = plain(state); if (next.count === 9 && next.nodes.length) { next.archived.push(next.nodes[0]); next.nodes = []; } return next; } });
  store.load(); store.transact(state => { state.count = 9; return state; }); const raw = f.values.get(f.options.key); f.setBroken(true); let called = false;
  const result = store.transact(state => { called = true; state.observations.push({ id: 'should-not-save' }); return state; });
  assert.equal(result.ok, false); assert.equal(called, false); assert.equal(result.settled, false); assert.equal(f.values.get(f.options.key), raw); assert.equal(store.snapshot().nodes.length, 1);
});
test('a read-only window can inspect saved state without settlement writes or fresh seed initialization', () => {
  const f = fixture(), first = f.create(); first.load(); first.transact(state => { state.count = 4; return state; });
  const raw = f.values.get(f.options.key), second = f.create({ initial: () => { throw new Error('must not seed'); }, settle: () => { throw new Error('must not settle'); } });
  assert.equal(second.peek().state.count, 4); assert.equal(f.values.get(f.options.key), raw);
  const empty = fixture(); assert.equal(empty.create().peek().state, null); assert.equal(empty.values.size, 0);
});
test('without an exclusive writer, loading never seeds or settles and mutations never run', () => {
  const f = fixture(); let seeded = false, transformed = false;
  const store = f.create({ canWrite: () => false, initial: () => { seeded = true; return f.options.initial(); } });
  assert.equal(store.load().error.code, 'READ_ONLY'); assert.equal(seeded, false); assert.equal(f.values.size, 0);
  assert.equal(store.transact(state => { transformed = true; return state; }).error.code, 'READ_ONLY');
  assert.equal(transformed, false); assert.equal(f.values.size, 0);
});
test('a read-only store still exposes the exact saved snapshot for backup without writing', () => {
  const f = fixture(), writer = f.create(); writer.load(); writer.transact(state => { state.observations.push({ id: 'kept' }); return state; });
  const raw = f.values.get(f.options.key), reader = f.create({ canWrite: () => false, settle: () => { throw new Error('must not settle'); } });
  assert.equal(reader.load().error.code, 'READ_ONLY');
  assert.deepEqual(plain(reader.snapshot()), plain(writer.snapshot())); assert.equal(f.values.get(f.options.key), raw);
});
test('losing write permission before commit cannot overwrite a mandatory terminal archive', () => {
  const f = fixture(); let permission = true;
  const store = f.create({ canWrite: () => permission, settle: state => { const next = plain(state); if (next.count === 9 && next.nodes.length) { next.archived.push({ ...next.nodes[0], endedAt: '2026-10-25' }); next.nodes = []; } return next; } });
  store.load(); store.transact(state => { state.count = 9; return state; });
  const result = store.transact(state => { permission = false; state.nodes = [{ id: 'resurrected' }]; state.archived = []; return state; });
  assert.equal(result.ok, false); assert.equal(result.error.code, 'READ_ONLY'); assert.equal(result.settled, true);
  assert.equal(store.snapshot().nodes.length, 0); assert.equal(store.snapshot().archived.length, 1);
  const reader = f.create({ canWrite: () => false }); reader.peek(); assert.equal(reader.snapshot().nodes.length, 0); assert.equal(reader.snapshot().archived.length, 1);
});
