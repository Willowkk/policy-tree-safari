import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument, dashboardRoot, element } from './helpers/dom.mjs';

const app = new URL('../public/app/', import.meta.url);
const source = name => readFileSync(new URL(name, app), 'utf8');
const registrySource = source('shell/kit-registry.js');
const envelopeSource = source('shell/master-envelope.js');
const shellSource = source('shell/shell.js');
const commitSource = source('shell/commit.js');

const exportedAt = '2026-11-30T02:00:00.000Z';
const plain = value => JSON.parse(JSON.stringify(value));

function envelope(payload, { at = exportedAt, version = 4 } = {}) {
  return JSON.stringify({
    envelope_version: version, app: 'cvp_kits_suite', exported_at: at,
    active_kits: Object.keys(payload), payload,
  });
}

function fakeKit(id, overrides = {}) {
  const record = { mounts: [], unmounts: 0, imports: [], exports: 0 };
  const kit = {
    id,
    name: id === 'policy_tree' ? 'Policy Tree' : id,
    version: 'test',
    exportData() { record.exports++; return { id, version: 1 }; },
    validateAndImportData(data, options) {
      record.imports.push({ data, options });
      if (options?.dryRun) return { nodes: 5, archives: 2, observations: 3, seats: 1, notice: '旧数据已按未知保留。' };
      return undefined;
    },
    mount(container, context) { record.mounts.push({ container, context }); },
    unmount() { record.unmounts++; },
    storageKey: () => 'local:' + id,
    getStatusSummary: () => ({ nodes: 5 }),
    statusLabel: () => '5 项生效 · 今日待确认',
    statusLine: () => ({ alert: true, parts: [{ count: 5, text: '项生效' }, { text: '今日待确认' }] }),
    ...overrides,
  };
  return { kit, record };
}

function harness({ writer = 'primary', hash = '#/', kits = [], now = exportedAt, migration = { moved: 0 } } = {}) {
  const home = dashboardRoot();
  const heading = element('h1');
  home.querySelector = selector => selector === 'h1' ? heading : null;
  home.hidden = true;
  const host = element('div');
  const content = element('div');

  const document = createDocument({
    ids: { 'cvp-dashboard': home, 'cvp-kit-host': host, 'cvp-kit-content': content },
  });

  const calls = { renders: [], messages: [], reviews: [], reviewClears: 0, notices: [], migrations: [], reloads: 0, updates: [] };
  const dashboard = {
    render(state) { calls.renders.push(state); },
    showMessage(text, options) { calls.messages.push({ text, error: !!options?.error }); },
    showNotice(text) { calls.notices.push(text); },
    showUpdateStatus(text) { calls.updates.push(text); },
    showUpdateStatus(text) { calls.updates.push(text); },
    showImportReview(review) { calls.reviews.push(review); },
    clearImportReview() { calls.reviewClears++; },
  };

  let handlers;
  const core = {
    status: writer, boundaries: 0, listeners: [],
    writerStatus() { return core.status; },
    beforeInteraction() { core.boundaries++; },
    subscribe(listener) { core.listeners.push(listener); return () => {}; },
    retryStorage() { calls.reloads++; },
  };
  const runtime = { now: () => now, day: () => now.slice(0, 10), storageKey: 'policy-tree:local:v1' };
  const history = { state: null, replaced: [], replaceState(state, title, url) { history.replaced.push(url); } };
  const windowListeners = {};
  const writerListeners = [];
  let writerState = writer;
  const window = {
    location: { hash },
    CvpDashboard: { create(root, bound) { handlers = bound; return dashboard; } },
    CvpWriter: {
      NAME: 'cvp-kits:writer',
      canWrite: () => writerState === 'primary',
      pending: () => false,
      subscribe(listener) { writerListeners.push(listener); return () => {}; },
      freeze() {},
    },
    CvpMigrate: { seats: options => { calls.migrations.push(options); return migration; } },
    SacredSeatStore: { key: 'policy-tree:sacred-seat:v1', codec: () => ({}) },
    PreviewCore: core,
    PreviewRuntime: runtime,
    addEventListener(type, handler) { (windowListeners[type] ||= []).push(handler); },
    scrollTo() { window.scrolled = (window.scrolled || 0) + 1; },
  };
  const navigator = { share: undefined, canShare: undefined, standalone: false };
  const timers = [];
  const url = { createObjectURL: () => 'blob:cvp-kits', revokeObjectURL() {} };

  const localStore = new Map();
  const localStorage = {
    getItem: key => localStore.has(key) ? localStore.get(key) : null,
    setItem: (key, value) => localStore.set(key, value),
    removeItem: key => localStore.delete(key),
  };
  const context = vm.createContext({
    window, document, history, navigator, File, URL: url, localStorage,
    setTimeout: handler => { timers.push(handler); return timers.length; },
    JSON, Date, Object, Array, Error, Set, Map, TextEncoder, queueMicrotask,
  });
  vm.runInContext(registrySource, context);
  for (const kit of kits) context.window.CvpKitRegistry.register(kit);
  vm.runInContext(envelopeSource, context);
  vm.runInContext(commitSource, context);
  vm.runInContext(shellSource, context);

  return {
    home, host, content, heading, document, core, calls, history, timers, url, navigator, window, writerListeners,
    storage: { snapshot: () => [...localStore.entries()].sort(), write: (key, value) => localStorage.setItem(key, value) },
    shell: context.window.CvpShell,
    dashboard: context.window.CvpDashboard,
    handlers: () => handlers,
    setWriter(value) { writerState = value; },
    go(hash) {
      window.location.hash = hash;
      for (const handler of windowListeners.hashchange || []) handler({});
    },
    file(name, text) { return { name, size: new TextEncoder().encode(String(text)).byteLength, text: async () => text }; },
  };
}

test('combined seats are split before anything renders, and the Hub says so once', () => {
  const h = harness({ migration: { moved: 3, total: 3 }, kits: [fakeKit('policy_tree').kit] });
  assert.equal(h.calls.migrations.length, 1, 'a writable workspace migrates on load');
  assert.equal(h.calls.migrations[0].policy.key, 'policy-tree:local:v1');
  assert.equal(h.calls.migrations[0].sacred.key, 'policy-tree:sacred-seat:v1');
  assert.equal(h.calls.reloads, 1, 'Policy Tree is reloaded so it stops holding the old seats');
  assert.deepEqual(h.calls.notices, ['已将 3 个神圣座位拆分迁移至独立套件。']);
});

test('an empty seat list migrates silently, without a notice', () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  assert.equal(h.calls.migrations.length, 1);
  assert.deepEqual(h.calls.notices, []);
});

test('a read-only workspace does not attempt the migration', () => {
  const h = harness({ writer: 'readonly', kits: [fakeKit('policy_tree').kit] });
  assert.equal(h.calls.migrations.length, 0);
  h.setWriter('primary');
  for (const listener of h.writerListeners) listener({ owned: true });
  assert.equal(h.calls.migrations.length, 1, 'it runs as soon as the lock is acquired');
});

test('a refused migration is reported instead of silently keeping the seats combined', () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit], migration: { moved: 0, error: '座位数据与现有记录冲突，未做任何更改：判例内容不同' } });
  assert.equal(h.calls.messages.at(-1).error, true);
  assert.match(h.calls.messages.at(-1).text, /冲突/);
  assert.deepEqual(h.calls.notices, []);
});

test('the Hub checks for updates and reports every honest outcome', async () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  const button = { disabled: false };
  await h.handlers().onCheckUpdate(button);
  assert.deepEqual(h.calls.updates, ['当前环境无法检查更新。'], 'no service worker support is stated plainly');

  for (const [result, expected] of [
    ['waiting', '新版本已准备好。请在提示中点「更新」。'],
    ['installing', '正在准备应用资源，请稍候。'],
    ['current', '未发现新版本。'],
  ]) {
    h.window.CvpPwa = { checkForUpdate: async () => result };
    await h.handlers().onCheckUpdate(button);
    assert.equal(h.calls.updates.at(-1), expected);
    assert.equal(button.disabled, false, 'the button is usable again');
  }

  h.window.CvpPwa = { checkForUpdate: async () => { throw new Error('offline'); } };
  await h.handlers().onCheckUpdate(button);
  assert.equal(h.calls.updates.at(-1), '暂时无法检查更新，请确认联网后重试。');
  assert.equal(h.calls.updates[1], '正在检查更新…');
});

test('the Hub checks for updates and reports every honest outcome', async () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  const button = { disabled: false };
  await h.handlers().onCheckUpdate(button);
  assert.deepEqual(h.calls.updates, ['当前环境无法检查更新。'], 'no service worker support is stated plainly');

  for (const [result, expected] of [
    ['waiting', '新版本已准备好。请在提示中点「更新」。'],
    ['installing', '正在准备应用资源，请稍候。'],
    ['current', '未发现新版本。'],
  ]) {
    h.window.CvpPwa = { checkForUpdate: async () => result };
    await h.handlers().onCheckUpdate(button);
    assert.equal(h.calls.updates.at(-1), expected);
    assert.equal(button.disabled, false, 'the button is usable again');
  }

  h.window.CvpPwa = { checkForUpdate: async () => { throw new Error('offline'); } };
  await h.handlers().onCheckUpdate(button);
  assert.equal(h.calls.updates.at(-1), '暂时无法检查更新，请确认联网后重试。');
  assert.equal(h.calls.updates[1], '正在检查更新…');
});

test('the shell exposes the workspace lock and the multi-key committer', () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  assert.equal(typeof h.shell.commit, 'function');
  assert.equal(h.shell.writer.NAME, 'cvp-kits:writer');
});

test('export writes one envelope per registered kit and stamps the run clock', () => {
  const tree = fakeKit('policy_tree');
  const notes = fakeKit('notes');
  const h = harness({ kits: [tree.kit, notes.kit] });
  const backup = JSON.parse(h.shell.exportBackup());
  assert.equal(backup.envelope_version, 4);
  assert.equal(backup.app, 'cvp_kits_suite');
  assert.equal(backup.exported_at, exportedAt);
  assert.deepEqual(backup.active_kits, ['policy_tree', 'notes']);
  assert.deepEqual(plain(backup.payload.notes), { id: 'notes', version: 1 });
  assert.equal(tree.record.exports + notes.record.exports, 2);
});

test('a single-kit envelope is accepted as-is and never reported as migrated', () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  const text = envelope({ policy_tree: { format: 'policy-tree-backup', version: 3 } });
  const parsed = h.shell.parseBackup(text);
  assert.equal(parsed.migrated, false);
  assert.deepEqual(Object.keys(parsed.payload), ['policy_tree']);
});

test('a backup naming a kit this build does not ship is refused before anything is written', () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  assert.throws(() => h.shell.parseBackup(envelope({ ghost: { version: 1 } })), /无法导入套件 ghost/);
});

test('a newer envelope version is refused before it can reach the review dialog', async () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ kits: [tree.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({ policy_tree: { version: 3 } }, { version: 5 })));
  assert.equal(h.calls.reviews.length, 0);
  assert.equal(tree.record.imports.length, 0, 'no dry run may start on an unsupported schema');
  assert.equal(h.calls.messages.at(-1).error, true);
  assert.match(h.calls.messages.at(-1).text, /备份格式或版本暂不支持/);
});

test('an unknown kit is refused through the UI path too, without a partial preview', async () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ kits: [tree.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({ policy_tree: { version: 3 }, ghost: { version: 1 } })));
  assert.equal(h.calls.reviews.length, 0);
  assert.equal(tree.record.imports.length, 0);
  assert.equal(h.calls.messages.at(-1).text, '此版本无法导入套件 ghost。');
  h.handlers().onConfirmImport();
  assert.equal(tree.record.imports.length, 0);
});

test('a backup carrying two kits validates both and commits them in registration order', async () => {
  const tree = fakeKit('policy_tree');
  const notes = fakeKit('notes');
  const h = harness({ kits: [tree.kit, notes.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({ policy_tree: { version: 3 }, notes: { version: 1 } })));

  assert.equal(tree.record.imports[0].options.dryRun, true);
  assert.equal(notes.record.imports[0].options.dryRun, true);
  assert.equal(h.calls.reviews[0].message, '2 个套件的备份已校验。');
  assert.match(h.calls.reviews[0].details[0], /^Policy Tree：当前节点 5/);

  h.handlers().onConfirmImport();
  assert.deepEqual(tree.record.imports.map(call => call.options?.dryRun ?? false), [true, false]);
  assert.equal(tree.record.imports.length, 2);
  assert.equal(notes.record.imports.length, 2);
  assert.equal(h.calls.messages.at(-1).text, 'Policy Tree、notes 已合并并保存到本机。');
});

test('a failure part-way through an import rolls every kit back and says so', async () => {
  const tree = fakeKit('policy_tree');
  const flaky = fakeKit('notes', {
    validateAndImportData(data, options) {
      if (!options?.dryRun) throw new Error('存储已满');
      return { nodes: 1, archives: 0, observations: 0, seats: 0 };
    },
  });
  const review = fakeKit('review');
  const h = harness({ kits: [tree.kit, flaky.kit, review.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({
    policy_tree: { version: 3 }, notes: { version: 1 }, review: { version: 1 },
  })));
  const stored = h.storage.snapshot();
  h.handlers().onConfirmImport();

  const message = h.calls.messages.at(-1);
  assert.equal(message.error, true);
  assert.match(message.text, /存储已满。所有改动已回滚/);
  assert.ok(!message.text.includes('已写入'), 'it must not claim a partial write survived');
  assert.deepEqual(h.storage.snapshot(), stored, 'every participating key is restored');
  assert.equal(review.record.imports.length, 1, 'later kits are not attempted after a failure');
});

test('the same review can be retried after storage recovers', async () => {
  const tree = fakeKit('policy_tree');
  let full = true;
  const notes = fakeKit('notes', {
    validateAndImportData(data, options) {
      if (!options?.dryRun && full) throw new Error('存储已满');
      return { nodes: 1, archives: 0, observations: 0, seats: 0 };
    },
  });
  const h = harness({ kits: [tree.kit, notes.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({ policy_tree: { version: 3 }, notes: { version: 1 } })));
  h.handlers().onConfirmImport();
  assert.equal(h.calls.messages.at(-1).error, true);

  full = false;
  h.handlers().onConfirmImport();
  assert.equal(h.calls.messages.at(-1).text, 'Policy Tree、notes 已合并并保存到本机。');
  assert.equal(h.calls.reviews.length, 1, 'retrying reuses the validated review rather than re-reading the file');
  assert.equal(h.calls.reviewClears, 2, 'the first inspection and the successful commit each close the dialog');
});

test('a first-kit failure also reports a full rollback rather than a partial one', async () => {
  const tree = fakeKit('policy_tree', {
    validateAndImportData(data, options) {
      if (!options?.dryRun) throw new Error('写入被拒绝');
      return { nodes: 1, archives: 0, observations: 0, seats: 0 };
    },
  });
  const notes = fakeKit('notes');
  const h = harness({ kits: [tree.kit, notes.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({ policy_tree: { version: 3 }, notes: { version: 1 } })));
  h.handlers().onConfirmImport();

  const message = h.calls.messages.at(-1);
  assert.equal(message.error, true);
  assert.match(message.text, /写入被拒绝。所有改动已回滚/);
  assert.equal(notes.record.imports.length, 1, 'notes only saw its dry run');
});

test('an old backup with seats splits them into the Sacred Seats kit', async () => {
  const tree = fakeKit('policy_tree');
  const seats = fakeKit('sacred_seat');
  const h = harness({ kits: [tree.kit, seats.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({
    policy_tree: { format: 'policy-tree-backup', version: 3, seats: [{ id: 'a' }, { id: 'b' }] },
  })));

  assert.equal(h.calls.reviews.length, 1);
  assert.ok(h.calls.reviews[0].details.some(line => line === '此备份含 2 个神圣座位，确认后将同时导入「神圣座位」套件。'));
  assert.equal(tree.record.imports[0].data.seats.length, 0, 'the tree payload no longer carries seats');
  assert.equal(seats.record.imports[0].data.seats.length, 2);

  h.handlers().onConfirmImport();
  assert.equal(seats.record.imports.length, 2, 'the seat kit commits as well');
  assert.equal(h.calls.messages.at(-1).text, 'Policy Tree、sacred_seat 已合并并保存到本机。');
});

test('a backup without seats reads as a plain single-kit restore', async () => {
  const tree = fakeKit('policy_tree');
  const seats = fakeKit('sacred_seat');
  const h = harness({ kits: [tree.kit, seats.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({
    policy_tree: { format: 'policy-tree-backup', version: 3, seats: [] },
  })));
  assert.equal(h.calls.reviews.length, 1);
  assert.ok(!h.calls.reviews[0].details.some(line => line.includes('神圣座位')));
  assert.equal(seats.record.imports.length, 0, 'the seat kit is not bothered');
});

test('a backup with seats but no seat kit is refused whole', async () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ kits: [tree.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({
    policy_tree: { format: 'policy-tree-backup', version: 3, seats: [{ id: 'a' }] },
  })));
  assert.equal(h.calls.reviews.length, 0);
  assert.equal(tree.record.imports.length, 0);
  assert.match(h.calls.messages.at(-1).text, /没有神圣座位套件/);
});

test('the hub is the landing route and a kit route swaps the whole document', () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ kits: [tree.kit] });
  assert.equal(h.home.hidden, false);
  assert.equal(h.host.hidden, true);
  assert.equal(h.document.title, 'CVP Kits');
  assert.equal(h.calls.renders.length, 1);
  assert.deepEqual(plain(h.calls.renders[0].kits), [{ id: 'policy_tree', name: '国策树', href: '#/kit/policy-tree', alert: true, parts: [{ label: '', count: '5', text: '项生效' }, { label: '', count: '', text: '今日待确认' }] }]);

  h.go('#/kit/policy-tree');
  assert.equal(h.home.hidden, true);
  assert.equal(h.host.hidden, false);
  assert.equal(h.document.title, 'Policy Tree · CVP Kits');
  assert.equal(h.host.attributes['aria-label'], 'Policy Tree');
  assert.equal(tree.record.mounts.length, 1);
  assert.equal(tree.record.mounts[0].container, h.content);
  assert.ok(h.host.focused);

  h.go('#/');
  assert.equal(tree.record.unmounts, 1);
  assert.equal(h.home.hidden, false);
  assert.equal(h.document.title, 'CVP Kits');
  assert.ok(h.heading.focused);
});

test('re-entering the same kit route neither remounts nor refocuses', () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ hash: '#/kit/policy-tree', kits: [tree.kit] });
  const focuses = h.host.focused;
  h.go('#/kit/policy-tree');
  assert.equal(tree.record.mounts.length, 1);
  assert.equal(tree.record.unmounts, 0);
  assert.equal(h.host.focused, focuses);
});

test('an unknown hash falls back to the hub without mounting anything', () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ hash: '#/kit/ghost', kits: [tree.kit] });
  assert.deepEqual(h.history.replaced, ['#/']);
  assert.equal(h.home.hidden, false);
  assert.equal(tree.record.mounts.length, 0);
});

test('a write-capable window is asked to settle missed days before a kit mounts', () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ kits: [tree.kit] });
  assert.equal(h.core.boundaries, 0);
  h.go('#/kit/policy-tree');
  assert.equal(h.core.boundaries, 1);
  h.go('#/');
  assert.equal(h.core.boundaries, 2, 'returning to the hub also settles the boundary');
  h.go('#/kit/policy-tree');
  assert.equal(h.core.boundaries, 3);
});

test('a read-only window still browses kits but never runs the write boundary', () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ writer: 'readonly', kits: [tree.kit] });
  h.go('#/kit/policy-tree');
  assert.equal(tree.record.mounts.length, 1);
  assert.equal(h.core.boundaries, 0);
  const last = h.calls.renders.at(-1);
  assert.equal(last.writer, 'readonly');
});

test('returning to the Hub repaints the row with the kit status as of that click', () => {
  let line = { alert: true, parts: [{ count: 5, text: '项生效' }, { text: '今日待确认' }] };
  const tree = fakeKit('policy_tree', { statusLine: () => line });
  const h = harness({ kits: [tree.kit] });
  assert.equal(plain(h.calls.renders.at(-1).kits)[0].parts[0].count, '5');

  h.go('#/kit/policy-tree');
  const mounted = h.calls.renders.length;
  line = { alert: false, parts: [{ count: 6, text: '项生效' }, { text: '今日可点亮' }] };
  assert.equal(h.calls.renders.length, mounted, 'a mounted kit does not repaint the hidden hub');

  h.go('#/');
  assert.equal(h.calls.renders.length, mounted + 1);
  assert.deepEqual(plain(h.calls.renders.at(-1).kits)[0], { id: 'policy_tree', name: '国策树', href: '#/kit/policy-tree', alert: false, parts: [{ label: '', count: '6', text: '项生效' }, { label: '', count: '', text: '今日可点亮' }] });
});

test('a kit that cannot describe itself loses its status line, not the whole Hub', () => {
  const broken = fakeKit('policy_tree', { statusLine() { throw new Error('状态读取失败'); } });
  const h = harness({ kits: [broken.kit] });
  assert.equal(h.home.hidden, false);
  const [card] = plain(h.calls.renders.at(-1).kits);
  assert.equal(card.name, '国策树');
  assert.deepEqual(plain(card.parts), []);
  assert.equal(card.alert, false);
  h.go('#/kit/policy-tree');
  h.go('#/');
  assert.equal(h.home.hidden, false, 'returning still works when the label throws');
});

test('a field focused inside an open dialog is nudged above the iOS keyboard', () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  const field = { matches: selector => selector === 'input, textarea, select', closest: selector => selector === 'dialog[open]' ? {} : null, scrolled: 0, scrollIntoView() { field.scrolled++; } };
  h.document.dispatch('focusin', { target: field });
  assert.equal(h.timers.length, 1);
  h.timers[0]();
  assert.equal(field.scrolled, 1);
});

test('focus outside a dialog is left to the browser', () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  const outside = { matches: () => true, closest: () => null, scrollIntoView() { throw new Error('should not scroll'); } };
  h.document.dispatch('focusin', { target: outside });
  const plain = { closest: () => ({}), matches: () => false };
  h.document.dispatch('focusin', { target: plain });
  assert.equal(h.timers.length, 0);
});

test('status changes from the kit re-render the hub only while it is visible', () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  const before = h.calls.renders.length;
  h.core.listeners[0]();
  assert.equal(h.calls.renders.length, before + 1);
  h.go('#/kit/policy-tree');
  const mounted = h.calls.renders.length;
  h.core.listeners[0]();
  assert.equal(h.calls.renders.length, mounted);
});

test('a non-JSON file is rejected without touching the kit', async () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ kits: [tree.kit] });
  await h.handlers().onImportFile(h.file('backup.txt', '{}'));
  assert.equal(h.calls.messages.at(-1).text, '请选择 JSON 备份文件。');
  assert.equal(h.calls.messages.at(-1).error, true);
  assert.equal(tree.record.imports.length, 0);
  assert.equal(h.calls.reviews.length, 0);
});

test('a valid backup is dry-run, summarised and only committed after confirmation', async () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ kits: [tree.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({ policy_tree: { format: 'policy-tree-backup', version: 3 } })));
  assert.equal(tree.record.imports.length, 1);
  assert.equal(tree.record.imports[0].options.dryRun, true);
  assert.equal(h.calls.reviews.length, 1);
  assert.equal(h.calls.reviews[0].message, 'Policy Tree 备份已校验。');
  assert.match(h.calls.reviews[0].details[0], /当前节点 5 · 过往轮次 2 · 成长观察 3$/);
  assert.equal(h.calls.reviews[0].details[1], '旧数据已按未知保留。');

  h.handlers().onConfirmImport();
  assert.equal(tree.record.imports.length, 2);
  assert.equal(tree.record.imports[1].options, undefined);
  assert.equal(h.calls.messages.at(-1).text, 'Policy Tree 已合并并保存到本机。');
  assert.equal(h.calls.reviewClears, 2, 'a new inspection clears the stale review, then confirming closes it');
});

test('a kit that throws during the dry run leaves no pending import behind', async () => {
  const tree = fakeKit('policy_tree', {
    validateAndImportData() { throw new Error('备份版本不受支持。'); },
  });
  const h = harness({ kits: [tree.kit] });
  await h.handlers().onImportFile(h.file('backup.json', envelope({ policy_tree: { version: 3 } })));
  assert.equal(h.calls.messages.at(-1).text, '备份版本不受支持。');
  assert.equal(h.calls.messages.at(-1).error, true);
  assert.equal(h.calls.reviews.length, 0);

  h.handlers().onConfirmImport();
  assert.equal(h.calls.messages.at(-1).text, '备份版本不受支持。');
});

test('confirming with nothing pending is a no-op, and cancel drops the review', async () => {
  const tree = fakeKit('policy_tree');
  const h = harness({ kits: [tree.kit] });
  h.handlers().onConfirmImport();
  assert.equal(tree.record.imports.length, 0);
  assert.equal(h.calls.messages.length, 0);

  await h.handlers().onImportFile(h.file('backup.json', envelope({ policy_tree: { version: 3 } })));
  h.handlers().onCancelImport();
  assert.equal(h.calls.reviewClears, 2);
  assert.equal(h.calls.messages.at(-1).text, '');
});

test('a refusing host falls back to a dated JSON download', async () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  const result = await h.shell.saveBackup('{"a":1}');
  assert.equal(result, 'downloaded');
  assert.equal(h.document.anchors.length, 1);
  assert.equal(h.document.anchors[0].download, 'cvp-kits-2026-11-30.json');
  assert.equal(h.document.anchors[0].href, 'blob:cvp-kits');
  assert.equal(h.timers.length, 1);
  h.timers[0]();
});

test('a home-screen app refuses to pretend a download happened', async () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  h.navigator.standalone = true;
  await assert.rejects(() => h.shell.saveBackup('{"a":1}'), /主屏幕模式下无法直接下载文件/);
  assert.equal(h.document.anchors.length, 0, 'no anchor click is attempted without a download shelf');

  await h.handlers().onExport();
  const message = h.calls.messages.at(-1);
  assert.equal(message.error, true);
  assert.match(message.text, /Safari/);
});

test('display-mode standalone counts too, since iOS reports it through matchMedia', async () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  h.window.matchMedia = query => ({ matches: query === '(display-mode: standalone)' });
  await assert.rejects(() => h.shell.saveBackup('{"a":1}'), /主屏幕模式/);
  h.window.matchMedia = () => ({ matches: false });
  assert.equal(await h.shell.saveBackup('{"a":1}'), 'downloaded');
});

test('a plain browser download is described as a request, not as a saved file', async () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  await h.handlers().onExport();
  assert.equal(h.calls.messages.at(-1).error, false);
  assert.match(h.calls.messages.at(-1).text, /下载项中存在该 JSON/);
  assert.equal(h.document.anchors.length, 1);
});

test('the share sheet is preferred, and cancelling it is not reported as a saved backup', async () => {
  const h = harness({ kits: [fakeKit('policy_tree').kit] });
  const shared = [];
  h.navigator.canShare = () => true;
  h.navigator.share = async payload => { shared.push(payload); };
  assert.equal(await h.shell.saveBackup('{"a":1}'), 'shared');
  assert.equal(shared.length, 1);
  assert.equal(shared[0].files[0].name, 'cvp-kits-2026-11-30.json');
  assert.equal(h.document.anchors.length, 0);

  h.navigator.share = async () => {
    const error = new Error('cancelled');
    error.name = 'AbortError';
    throw error;
  };
  assert.equal(await h.shell.saveBackup('{"a":1}'), 'cancelled');
  assert.equal(h.document.anchors.length, 0, 'a cancelled share must not quietly download instead');
});
