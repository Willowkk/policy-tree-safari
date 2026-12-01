import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/app/shell/commit.js', import.meta.url), 'utf8');

function storage(initial = {}, { failKey = null, failRollback = false } = {}) {
  const map = new Map(Object.entries(initial));
  let failed = false;
  const guard = key => {
    if (failRollback && failed) throw new Error('回滚被拒绝');
    if (key === failKey && !failed) { failed = true; throw new Error('存储已满'); }
  };
  return {
    map,
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem(key, value) { guard(key); map.set(key, value); },
    removeItem(key) { guard(key); map.delete(key); },
  };
}

function harness(options) {
  const store = storage({ 'policy-tree:local:v1': '{"revision":7}', 'policy-tree:sacred-seat:v1': '{"revision":3}' }, options);
  const frozen = [];
  const context = vm.createContext({
    window: { CvpWriter: { freeze: reason => frozen.push(reason) } },
    Set, Array, Error, Object,
  });
  vm.runInContext(source, context);
  return { commit: context.window.CvpCommit, store, frozen, options };
}

test('two keys land together and the caller sees what was written', () => {
  const h = harness();
  const result = h.commit.apply(h.store, [
    { key: 'policy-tree:local:v1', value: '{"revision":8}' },
    { key: 'policy-tree:sacred-seat:v1', value: '{"revision":4}' },
  ]);
  assert.deepEqual([...result.keys], ['policy-tree:local:v1', 'policy-tree:sacred-seat:v1']);
  assert.equal(result.writes, 2);
  assert.equal(h.store.map.get('policy-tree:local:v1'), '{"revision":8}');
  assert.equal(h.store.map.get('policy-tree:sacred-seat:v1'), '{"revision":4}');
});

test('a failed second write restores the first key, revision included', () => {
  const h = harness({ failKey: 'policy-tree:sacred-seat:v1' });
  assert.throws(
    () => h.commit.apply(h.store, [
      { key: 'policy-tree:local:v1', value: '{"revision":8}' },
      { key: 'policy-tree:sacred-seat:v1', value: '{"revision":4}' },
    ]),
    error => error.code === 'WRITE_FAILED' && /已回滚/.test(error.message),
  );
  assert.equal(h.store.map.get('policy-tree:local:v1'), '{"revision":7}', 'the earlier key is exactly as before');
  assert.equal(h.store.map.get('policy-tree:sacred-seat:v1'), '{"revision":3}');
  assert.equal(h.frozen.length, 0, 'a clean rollback is not a fatal state');
});

test('a key that did not exist before is removed again on rollback', () => {
  const h = harness({ failKey: 'policy-tree:notes:v1' });
  const store = h.store;
  store.map.delete('policy-tree:local:v1');
  assert.throws(() => h.commit.apply(store, [
    { key: 'policy-tree:local:v1', value: '{"revision":1}' },
    { key: 'policy-tree:notes:v1', value: '{"revision":1}' },
  ]), error => error.code === 'WRITE_FAILED');
  assert.equal(store.map.has('policy-tree:local:v1'), false, 'a key created by this commit does not survive');
});

test('a deletion is rolled back too', () => {
  const h = harness({ failKey: 'policy-tree:sacred-seat:v1' });
  assert.throws(() => h.commit.apply(h.store, [
    { key: 'policy-tree:local:v1', value: null },
    { key: 'policy-tree:sacred-seat:v1', value: '{"revision":4}' },
  ]), error => error.code === 'WRITE_FAILED');
  assert.equal(h.store.map.get('policy-tree:local:v1'), '{"revision":7}');
});

test('a rollback that fails freezes the workspace instead of claiming success', () => {
  const h = harness({ failKey: 'policy-tree:sacred-seat:v1', failRollback: true });
  assert.throws(
    () => h.commit.apply(h.store, [
      { key: 'policy-tree:local:v1', value: '{"revision":8}' },
      { key: 'policy-tree:sacred-seat:v1', value: '{"revision":4}' },
    ]),
    error => error.code === 'ROLLBACK_FAILED' && /立即导出备份/.test(error.message),
  );
  assert.equal(h.frozen.length, 1);
  assert.match(h.frozen[0], /回滚未完成/);
  assert.match(h.frozen[0], /立即导出备份/);
});

test('an empty write set is rejected before any key is touched', () => {
  const h = harness();
  assert.throws(() => h.commit.apply(h.store, []), error => error.code === 'INVALID_WRITES');
  assert.equal(h.store.map.get('policy-tree:local:v1'), '{"revision":7}');
});

test('a caller writing through its own stores is rolled back the same way', () => {
  const h = harness();
  assert.throws(
    () => h.commit.run(h.store, ['policy-tree:local:v1', 'policy-tree:sacred-seat:v1'], () => {
      h.store.setItem('policy-tree:local:v1', '{"revision":8}');
      throw new Error('套件写入失败');
    }),
    error => error.code === 'WRITE_FAILED' && /套件写入失败/.test(error.message) && /已回滚/.test(error.message),
  );
  assert.equal(h.store.map.get('policy-tree:local:v1'), '{"revision":7}');
});

test('a failed restore during run freezes the workspace instead of pretending', () => {
  const map = new Map([['a', '1']]);
  let broken = false;
  const storage = {
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => { if (broken) throw new Error('回滚被拒绝'); map.set(key, value); },
    removeItem: key => map.delete(key),
  };
  const frozen = [];
  const context = vm.createContext({ window: { CvpWriter: { freeze: reason => frozen.push(reason) } }, Set, Array, Error, Object });
  vm.runInContext(source, context);
  assert.throws(() => context.window.CvpCommit.run(storage, ['a'], () => {
    storage.setItem('a', '2');
    broken = true;
    throw new Error('写入中断');
  }), error => error.code === 'ROLLBACK_FAILED' && /立即导出备份/.test(error.message));
  assert.equal(frozen.length, 1);
});
