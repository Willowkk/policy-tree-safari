import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/app/preview-store.js', import.meta.url), 'utf8');

function harness({ persist } = {}) {
  const values = new Map();
  const calls = [];
  const context = vm.createContext({
    window: {}, JSON, Object, Number, Error, Promise, Map,
    ...(persist === null ? {} : {
      navigator: {
        storage: {
          persist() {
            calls.push('persist');
            return persist ? persist() : Promise.resolve(true);
          },
        },
      },
    }),
  });
  vm.runInContext(source, context);
  const store = context.window.PreviewStore.create({
    storage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    key: 'policy-tree:local:v1',
    initial: () => ({ nodes: [] }),
    validate: state => state,
    settle: state => state,
    now: () => '2026-12-01T00:00:00.000Z',
  });
  return { store, calls, values };
}

test('persistence is requested once, on the first successful write only', () => {
  const h = harness();
  assert.equal(h.store.load().ok, true);
  assert.deepEqual(h.calls, ['persist']);

  assert.equal(h.store.transact(state => ({ ...state, nodes: [{ id: 'a' }] })).ok, true);
  assert.equal(h.store.transact(state => ({ ...state, nodes: [] })).ok, true);
  assert.deepEqual(h.calls, ['persist'], 'a granted or denied origin does not change mid-session');
});

test('a rejected persistence request never fails or delays the save', () => {
  const h = harness({ persist: () => Promise.reject(new Error('denied')) });
  const written = h.store.load();
  assert.equal(written.ok, true);
  assert.ok(h.values.get('policy-tree:local:v1'), 'the record is on disk regardless');
  assert.deepEqual(h.calls, ['persist']);
});

test('a host without the storage API still saves', () => {
  const h = harness({ persist: null });
  assert.equal(h.store.load().ok, true);
  assert.ok(h.values.get('policy-tree:local:v1'));
});
