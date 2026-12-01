import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/app/shell/kit-registry.js', import.meta.url), 'utf8');

function registry() {
  const context = vm.createContext({ window: {}, TypeError, Error, Map, Object, Set });
  vm.runInContext(source, context);
  return context.window.CvpKitRegistry;
}

function kit(id = 'policy_tree', overrides = {}) {
  return {
    id,
    name: 'Policy Tree',
    version: 'v0.5',
    mount() {},
    unmount() {},
    getStatusSummary: () => ({ ok: true }),
    exportData: () => ({ format: 'policy-tree-backup', version: 3 }),
    validateAndImportData: () => undefined,
    ...overrides,
  };
}

test('a complete kit registers once and is listed in registration order', () => {
  const kits = registry();
  const first = kits.register(kit());
  const second = kits.register(kit('notes', { name: 'Notes' }));
  assert.equal(first.id, 'policy_tree');
  assert.deepEqual([...kits.list()].map(item => item.id), ['policy_tree', 'notes']);
  assert.equal(kits.get('notes'), second);
});

test('routes turn underscores into hyphens so hashes stay readable', () => {
  const kits = registry();
  assert.equal(kits.route('policy_tree'), '#/kit/policy-tree');
  assert.equal(kits.route('deep_work_log'), '#/kit/deep-work-log');
  assert.equal(kits.atRoute('#/kit/policy-tree'), undefined);
  kits.register(kit());
  assert.equal(kits.atRoute('#/kit/policy-tree').id, 'policy_tree');
  assert.equal(kits.atRoute('#/kit/policytree'), undefined);
  assert.equal(kits.atRoute('#/'), undefined);
});

test('every contract method is required before a kit joins the registry', () => {
  const kits = registry();
  for (const method of ['mount', 'unmount', 'getStatusSummary', 'exportData', 'validateAndImportData']) {
    const broken = kit('broken', { [method]: undefined });
    assert.throws(() => kits.register(broken), /契约无效/);
    assert.equal(kits.get('broken'), undefined);
  }
});

test('ids must be lowercase snake_case so backup payload keys stay stable', () => {
  const kits = registry();
  for (const id of ['PolicyTree', '1tree', 'policy-tree', 'policy tree', '_tree', '']) {
    assert.throws(() => kits.register(kit(id)), /契约无效/, id);
  }
  assert.throws(() => kits.register(kit(42)), /契约无效/);
  assert.throws(() => kits.register(null), /契约无效/);
  assert.throws(() => kits.register(kit('policy_tree', { name: '' })), /契约无效/);
  assert.throws(() => kits.register(kit('policy_tree', { version: '' })), /契约无效/);
});

test('a duplicate id is rejected instead of silently replacing the mounted kit', () => {
  const kits = registry();
  kits.register(kit());
  assert.throws(() => kits.register(kit()), /重复注册：policy_tree/);
  assert.equal(kits.list().length, 1);
});

test('the registry surface is frozen against accidental extension', () => {
  const kits = registry();
  const keys = Object.keys(kits).sort();
  assert.deepEqual(keys, ['atRoute', 'get', 'list', 'register', 'route']);
  assert.ok(Object.isFrozen(kits));
});
