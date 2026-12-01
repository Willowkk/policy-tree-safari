import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = new URL('../public/app/', import.meta.url);
const files = ['shared/values.js', 'shared/seats.js', 'shell/master-envelope.js', 'shell/commit.js', 'shell/migrate.js'];

const seat = (id, overrides = {}) => ({
  id, name: id, rule: '规则', task: '',
  main: { count: 1, generation: 1 }, aux: { count: 0, generation: 1 },
  cases: [], records: [],
  ...overrides,
});

function harness({ policySeats = [], sacredSeats = null, failKey = null } = {}) {
  const map = new Map();
  const writes = [];
  let failedOnce = false;
  const context = vm.createContext({ window: {}, JSON, Object, Array, Set, Map, Error, Number, Date, Promise });
  for (const file of files) vm.runInContext(readFileSync(new URL(file, app), 'utf8'), context);
  const { CvpMasterEnvelope: envelope, CvpMigrate: migrate } = context.window;
  const policyCodec = envelope.codecFor({ id: 'policy_tree', format: 'policy-tree-backup', version: 3 });
  const sacredCodec = envelope.codecFor({ id: 'sacred_seat', format: 'sacred-seat-backup', version: 1, localFormat: 'cvp-kit-local' });

  const at = '2026-12-01T02:00:00.000Z';
  map.set('policy-tree:local:v1', JSON.stringify(policyCodec.encode({
    state: { date: '2026-12-01', nodes: [], seats: policySeats }, revision: 3, savedAt: at,
  })));
  if (sacredSeats !== null) {
    map.set('policy-tree:sacred-seat:v1', JSON.stringify(sacredCodec.encode({
      state: { format: 'sacred-seat-backup', version: 1, seats: sacredSeats }, revision: 1, savedAt: at,
    })));
  }

  const storage = {
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => {
      if (key === failKey && !failedOnce) { failedOnce = true; throw new Error('存储已满'); }
      writes.push(key); map.set(key, value);
    },
    removeItem: key => { writes.push(key); map.delete(key); },
  };

  const run = () => migrate.seats({
    storage, now: () => at,
    policy: { key: 'policy-tree:local:v1', codec: policyCodec },
    sacred: { key: 'policy-tree:sacred-seat:v1', codec: sacredCodec },
  });

  const read = () => ({
    policy: policyCodec.decode(JSON.parse(map.get('policy-tree:local:v1')), map.get('policy-tree:local:v1'), at),
    sacred: map.has('policy-tree:sacred-seat:v1')
      ? sacredCodec.decode(JSON.parse(map.get('policy-tree:sacred-seat:v1')), map.get('policy-tree:sacred-seat:v1'), at)
      : null,
  });
  return { run, read, map, writes };
}

test('seats move to their own key and are cleared from the tree record', () => {
  const h = harness({ policySeats: [seat('a'), seat('b')] });
  const result = h.run();
  assert.deepEqual({ ...result }, { moved: 2, total: 2 });
  const after = h.read();
  assert.deepEqual(after.sacred.state.seats.map(s => s.id), ['a', 'b']);
  assert.deepEqual(after.policy.state.seats, []);
  assert.equal(after.policy.revision, 4, 'the tree record is rewritten as a real save');
  assert.equal(after.sacred.revision, 1);
});

test('an empty seat list is left alone, with no write and no notice', () => {
  const h = harness({ policySeats: [] });
  const result = h.run();
  assert.equal(result.moved, 0);
  assert.deepEqual(h.writes, []);
  assert.equal(h.read().policy.revision, 3);
});

test('existing seats merge by id instead of being overwritten', () => {
  const h = harness({ policySeats: [seat('a'), seat('b')], sacredSeats: [seat('b'), seat('c')] });
  const result = h.run();
  assert.deepEqual({ ...result }, { moved: 2, total: 3 });
  const after = h.read();
  assert.deepEqual(after.sacred.state.seats.map(s => s.id).sort(), ['a', 'b', 'c']);
  assert.deepEqual(after.policy.state.seats, []);
});

test('a conflicting duplicate blocks the whole migration and leaves both keys untouched', () => {
  const record = { id: 'r1', at: '2026-11-01T02:00:00.000Z', type: 'completed', chain: 'main', generation: 1, task: '', note: '本地记录' };
  const conflicting = seat('b', { records: [record] });
  const h = harness({ policySeats: [seat('a'), seat('b', { records: [{ ...record, note: '另一份记录' }] })], sacredSeats: [conflicting] });
  const before = { policy: h.map.get('policy-tree:local:v1'), sacred: h.map.get('policy-tree:sacred-seat:v1') };
  const result = h.run();
  assert.equal(result.moved, 0);
  assert.match(result.error, /冲突/);
  assert.deepEqual(h.writes, []);
  assert.equal(h.map.get('policy-tree:local:v1'), before.policy);
  assert.equal(h.map.get('policy-tree:sacred-seat:v1'), before.sacred);
});

test('a failed second write rolls the seat key back and reports the failure', () => {
  const h = harness({ policySeats: [seat('a')], failKey: 'policy-tree:local:v1' });
  assert.throws(() => h.run(), error => error.code === 'WRITE_FAILED');
  assert.equal(h.map.has('policy-tree:sacred-seat:v1'), false, 'the seat key did not survive the rollback');
  const after = h.read();
  assert.deepEqual(after.policy.state.seats.map(s => s.id), ['a']);
  assert.equal(after.policy.revision, 3);
});

test('an unreadable tree record is reported instead of guessed at', () => {
  const h = harness({ policySeats: [seat('a')] });
  h.map.set('policy-tree:local:v1', '{"format":"policy-tree-growth-local","version":3,"revision":1}');
  const result = h.run();
  assert.equal(result.moved, 0);
  assert.match(result.error, /未拆分座位/);
  assert.deepEqual(h.writes, []);
});
