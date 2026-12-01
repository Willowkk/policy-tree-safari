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
  activeNodesCount: 5, maxMaintainedRound: 12, nightlyStatus: 'pending',
  needsNightlyConfirm: true, dailyAllowanceLeft: 1, ...overrides,
});

test('the kit registers itself under the backup key the legacy files already use', () => {
  const { kit: policyKit } = kit(summary());
  assert.equal(policyKit.id, 'policy_tree');
  assert.equal(policyKit.version, 'v0.5');
});

test('the Hub row leads with what needs attention, then the ledger', () => {
  const pending = kit(summary()).kit.statusLines();
  assert.deepEqual({ ...pending }, { primary: '昨晚待确认', secondary: '进行中 5 条 · 最长 12 天', alert: true });

  const allowed = kit(summary({ needsNightlyConfirm: false, nightlyStatus: 'confirmed', dailyAllowanceLeft: 1 })).kit.statusLines();
  assert.deepEqual({ ...allowed }, { primary: '今日可点亮', secondary: '进行中 5 条 · 最长 12 天', alert: false });

  const used = kit(summary({ needsNightlyConfirm: false, nightlyStatus: 'confirmed', dailyAllowanceLeft: 0 })).kit.statusLines();
  assert.equal(used.primary, '今日已点亮');
});

test('an empty tree offers today instead of reporting a nightly state that cannot exist', () => {
  assert.deepEqual({ ...kit(summary({ activeNodesCount: 0 })).kit.statusLines() }, { primary: '还没有国策', secondary: '今日可点亮', alert: false });
  assert.deepEqual({ ...kit(summary({ activeNodesCount: 0, needsNightlyConfirm: true })).kit.statusLines() }, { primary: '还没有国策', secondary: '今日可点亮', alert: false });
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
