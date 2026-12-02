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

const plain = value => JSON.parse(JSON.stringify(value));
const summary = (overrides = {}) => ({
  activeNodesCount: 5, maxMaintainedRound: 12, nightlyStatus: 'pending',
  needsNightlyConfirm: true, dailyAllowanceLeft: 1, ...overrides,
});

test('the kit registers itself under the backup key the legacy files already use', () => {
  const { kit: policyKit } = kit(summary());
  assert.equal(policyKit.id, 'policy_tree');
  assert.equal(policyKit.version, 'v0.5');
});

test('the Hub row counts active policies and leads with what needs attention', () => {
  const pending = plain(kit(summary()).kit.statusLine());
  assert.deepEqual(pending, { alert: true, parts: [{ count: 5, text: '项生效' }, { text: '今日待确认' }] });

  const allowed = plain(kit(summary({ needsNightlyConfirm: false, dailyAllowanceLeft: 1 })).kit.statusLine());
  assert.deepEqual(allowed, { alert: false, parts: [{ count: 5, text: '项生效' }, { text: '今日可点亮' }] });

  const used = kit(summary({ needsNightlyConfirm: false, dailyAllowanceLeft: 0 })).kit.statusLine();
  assert.equal(used.parts[1].text, '今日已点亮');
});

test('an empty tree offers today instead of reporting a nightly state that cannot exist', () => {
  assert.deepEqual(plain(kit(summary({ activeNodesCount: 0 })).kit.statusLine()),
    { alert: false, parts: [{ text: '还没有国策' }, { text: '今日可点亮' }] });
  assert.deepEqual(plain(kit(summary({ activeNodesCount: 0, needsNightlyConfirm: true })).kit.statusLine()),
    { alert: false, parts: [{ text: '还没有国策' }, { text: '今日可点亮' }] });
});

test('the plain-text label still reads as one sentence for non-row consumers', () => {
  assert.equal(kit(summary()).kit.statusLabel(), '5 项生效 · 今日待确认');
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
