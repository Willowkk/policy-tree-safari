import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument, dashboardRoot } from './helpers/dom.mjs';

const source = readFileSync(new URL('../public/app/shell/dashboard.js', import.meta.url), 'utf8');

function harness() {
  const root = dashboardRoot();
  const document = createDocument();
  const calls = { export: 0, importFile: [], confirm: 0, cancel: 0 };
  const context = vm.createContext({ window: {}, document, JSON, Array, Error, Set, Object });
  vm.runInContext(source, context);
  const dashboard = context.window.CvpDashboard.create(root, {
    onExport() { calls.export++; },
    onImportFile(file) { calls.importFile.push(file); },
    onConfirmImport() { calls.confirm++; },
    onCancelImport() { calls.cancel++; },
  });
  return { root, dashboard, calls, field: key => root.field(key) };
}

const kits = [
  { name: 'PolicyTree', href: '#/kit/policy-tree', primary: '昨晚待确认', secondary: '进行中 3 条 · 最长 12 天', alert: true },
  { name: 'Notes', href: '#/kit/notes', primary: '还没有笔记', secondary: '', alert: false },
];

test('the hub template only ever exposes handles the dashboard actually binds', () => {
  const h = harness();
  assert.deepEqual(h.root.classList.added, ['cvp-dashboard']);
  assert.deepEqual(h.root.fieldKeys().sort(), [
    'cancel', 'confirm', 'export', 'file', 'import', 'kits',
    'message', 'notice', 'review', 'reviewDetails', 'reviewError', 'reviewMessage',
    'update', 'updateStatus',
  ]);
  assert.match(h.root.innerHTML, /<h1 tabindex="-1">CVP Kits<\/h1>/);
});

test('writes are gated by the writer lock, and export survives a read-only window', () => {
  const h = harness();
  h.dashboard.render({ writer: 'loading', kits });
  assert.equal(h.field('export').disabled, true);
  assert.equal(h.field('import').disabled, true);
  assert.equal(h.field('confirm').disabled, true);

  h.dashboard.render({ writer: 'readonly', kits });
  assert.equal(h.field('export').disabled, false);
  assert.equal(h.field('import').disabled, true);
  assert.equal(h.field('confirm').disabled, true);

  h.dashboard.render({ writer: 'primary', kits });
  assert.equal(h.field('export').disabled, false);
  assert.equal(h.field('import').disabled, false);
  assert.equal(h.field('confirm').disabled, false);
});

test('each kit becomes one full-width navigation row with no icon box', () => {
  const h = harness();
  h.dashboard.render({ writer: 'primary', kits });
  const [tree, notes] = h.field('kits').children;
  assert.equal(tree.tagName, 'A');
  assert.equal(tree.className, 'cvpd-row');
  assert.equal(tree.href, '#/kit/policy-tree');
  assert.equal(tree.children.length, 2, 'content plus chevron, nothing else');

  const [main, chevron] = tree.children;
  const [title, status] = main.children;
  assert.equal(title.textContent, 'PolicyTree');
  assert.equal(status.textContent, '昨晚待确认 · 进行中 3 条 · 最长 12 天');
  assert.equal(chevron.textContent, '›');
  assert.equal(chevron.attributes['aria-hidden'], 'true');

  const [noteMain] = notes.children;
  assert.equal(noteMain.children[1].textContent, '还没有笔记', 'an empty secondary line is not padded with a separator');
  assert.ok(h.field('kits').children.every(row => row.tagName === 'A'), 'the icon grid is gone');
});

test('a status that needs attention is flagged, without turning the row into a button', () => {
  const h = harness();
  h.dashboard.render({ writer: 'primary', kits });
  const status = h.field('kits').children[0].children[0].children[1];
  assert.equal(status.className, 'cvpd-row-status is-alert');
  const quiet = h.field('kits').children[1].children[0].children[1];
  assert.equal(quiet.className, 'cvpd-row-status');
});

test('an empty registry renders a plain note instead of an empty grid', () => {
  const h = harness();
  h.dashboard.render({ writer: 'primary', kits: [] });
  const [empty] = h.field('kits').children;
  assert.equal(empty.tagName, 'P');
  assert.equal(empty.className, 'cvpd-empty');
  assert.equal(empty.textContent, '暂无可用套件。');
  assert.equal(h.field('import').disabled, false, 'the lock state still updates with nothing to show');
});

test('an unchanged kit list is not rebuilt, but the lock state still updates', () => {
  const h = harness();
  h.dashboard.render({ writer: 'primary', kits });
  const before = h.field('kits').children;
  let rebuilds = 0;
  const replace = h.field('kits').replaceChildren;
  h.field('kits').replaceChildren = (...items) => { rebuilds++; replace(...items); };

  h.dashboard.render({ writer: 'primary', kits: kits.map(kit => ({ ...kit })) });
  assert.equal(rebuilds, 0);
  assert.equal(h.field('kits').children, before);

  h.dashboard.render({ writer: 'primary', kits: [...kits, { name: 'Review', href: '#/kit/review' }] });
  assert.equal(rebuilds, 1);
  assert.equal(h.field('kits').children.length, 3);
});

test('status messages report tone and clear themselves, and stay silent when empty', () => {
  const h = harness();
  h.dashboard.showMessage('已发起完整 JSON 下载。');
  assert.equal(h.field('message').textContent, '已发起完整 JSON 下载。');
  assert.equal(h.field('message').dataset.tone, 'good');
  assert.equal(h.field('message').hidden, false);

  h.dashboard.showMessage('备份文件需小于 20 MiB。', { error: true });
  assert.equal(h.field('message').dataset.tone, 'warning');

  h.dashboard.showMessage('');
  assert.equal(h.field('message').hidden, true);
});

test('an error raised while the review dialog is open stays inside the dialog', () => {
  const h = harness();
  h.dashboard.showImportReview({ message: 'Policy Tree 备份已校验。', details: ['当前节点 5'] });
  h.dashboard.showMessage('保存失败，请重试。', { error: true });
  assert.equal(h.field('reviewError').textContent, '保存失败，请重试。');
  assert.equal(h.field('reviewError').hidden, false);
  assert.equal(h.field('message').hidden, true);
});

test('the review dialog lists import details, hides an empty list and opens once', () => {
  const h = harness();
  h.dashboard.showImportReview({ message: '已校验旧版备份。', details: ['当前节点 5 · 过往轮次 2', '旧版正文按本机优先合并', '', null] });
  assert.equal(h.field('review').open, true);
  assert.equal(h.field('reviewMessage').textContent, '已校验旧版备份。');
  assert.equal(h.field('reviewDetails').children.length, 2);
  assert.equal(h.field('reviewDetails').hidden, false);

  h.dashboard.showImportReview({ message: 'Policy Tree 备份已校验。' });
  assert.equal(h.field('reviewDetails').children.length, 0);
  assert.equal(h.field('reviewDetails').hidden, true);
  assert.equal(h.field('reviewMessage').textContent, 'Policy Tree 备份已校验。');
});

test('clearing the review only closes a dialog that is actually open', () => {
  const h = harness();
  h.dashboard.clearImportReview();
  assert.equal(h.field('review').open, false);
  h.dashboard.showImportReview({ message: '校验中。', details: [] });
  h.dashboard.clearImportReview();
  assert.equal(h.field('review').open, false);
});

test('the update check reports its own state line, separate from backup messages', () => {
  const h = harness();
  h.dashboard.showUpdateStatus('正在检查更新…');
  assert.equal(h.field('updateStatus').textContent, '正在检查更新…');
  assert.equal(h.field('updateStatus').hidden, false);
  h.dashboard.showUpdateStatus('');
  assert.equal(h.field('updateStatus').hidden, true);
  assert.equal(h.field('message').textContent, '', 'the backup message line is untouched');
});

test('the hidden file input forwards a chosen backup once and resets itself', () => {
  const h = harness();
  h.field('file').dispatch('change');
  assert.deepEqual(h.calls.importFile, []);

  const file = { name: 'backup.json', size: 12 };
  h.field('file').files = [file];
  h.field('file').value = 'C:\\fakepath\\backup.json';
  h.field('file').dispatch('change');
  assert.deepEqual(h.calls.importFile, [file]);
  assert.equal(h.field('file').value, '');

  h.field('export').dispatch('click');
  h.field('confirm').dispatch('click');
  h.field('cancel').dispatch('click');
  assert.equal(h.calls.export, 1);
  assert.equal(h.calls.confirm, 1);
  assert.equal(h.calls.cancel, 1);
});

test('dismissing the dialog with Escape is intercepted and routed to cancel', () => {
  const h = harness();
  h.dashboard.showImportReview({ message: 'Policy Tree 备份已校验。' });
  let prevented = false;
  h.field('review').dispatch('cancel', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(h.calls.cancel, 1);
});
