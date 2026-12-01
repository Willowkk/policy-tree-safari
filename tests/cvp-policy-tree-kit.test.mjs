import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = new URL('../public/app/', import.meta.url);
const registrySource = readFileSync(new URL('shell/kit-registry.js', app), 'utf8');
const kitSource = readFileSync(new URL('shell/policy-tree-kit.js', app), 'utf8');

function kit(summary) {
  const workspace = { hidden: false, parentNode: null, querySelectorAll: () => [] };
  const context = vm.createContext({
    window: {
      PreviewCore: {
        getStatusSummary: () => summary,
        writerStatus: () => 'primary',
        subscribe() {},
        beforeInteraction() {},
        validateImport() {},
        importData() {},
        exportData: () => ({}),
      },
      PreviewBackup: { parse: value => value },
    },
    document: { getElementById: () => workspace },
    Object, JSON, Error, Map, Set,
  });
  vm.runInContext(registrySource, context);
  vm.runInContext(kitSource, context);
  return { kit: context.window.PolicyTreeKit, workspace };
}

const summary = (overrides = {}) => ({
  activeNodesCount: 5, nightlyStatus: 'pending', dailyAllowanceLeft: 1, ...overrides,
});

test('the kit registers itself under the backup key the legacy files already use', () => {
  const { kit: policyKit } = kit(summary());
  assert.equal(policyKit.id, 'policy_tree');
  assert.equal(policyKit.version, 'v0.5');
});

test('the Hub label counts active policies and states last night in two words', () => {
  assert.equal(kit(summary()).kit.statusLabel(), '5 条国策 · 昨晚待确认');
  assert.equal(kit(summary({ nightlyStatus: 'confirmed' })).kit.statusLabel(), '5 条国策 · 昨晚已确认');
  assert.equal(kit(summary({ nightlyStatus: 'none' })).kit.statusLabel(), '5 条国策');
});

test('an empty tree says so instead of reporting a nightly state that cannot exist', () => {
  assert.equal(kit(summary({ activeNodesCount: 0 })).kit.statusLabel(), '还没有国策');
  assert.equal(kit(summary({ activeNodesCount: 0, nightlyStatus: 'confirmed' })).kit.statusLabel(), '还没有国策');
});

test('mounting moves the existing workspace instead of rebuilding it', () => {
  const { kit: policyKit, workspace } = kit(summary());
  const host = { children: [], appendChild(node) { this.children.push(node); node.parentNode = this; } };
  policyKit.mount(host, {});
  assert.deepEqual(host.children, [workspace]);
  assert.equal(workspace.hidden, false);
  policyKit.unmount();
  assert.equal(workspace.hidden, true);
});
