import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { load } from './helpers/scripts.mjs';

const source = readFileSync(new URL('../public/app/preview-seats.js', import.meta.url), 'utf8');
const backupSource = readFileSync(new URL('../public/app/preview-backup.js', import.meta.url), 'utf8');
const json = value => JSON.parse(JSON.stringify(value));
function harness() {
  const listeners = new Map(), notifications = [], writes = [], beforeWrites = [];
  let nextId = 0, mode = 'ok', clock = '2026-10-26T04:00:00.000Z';
  const root = {
    innerHTML: '',
    addEventListener(type, handler) { listeners.set(type, handler); },
    contains() { return true; },
    querySelector() { return null; },
  };
  const context = vm.createContext({
    window: {}, Date, Intl, Map, Set, JSON, Error, TextEncoder, TextDecoder,
    crypto: { randomUUID: () => `generated-${++nextId}` },
    document: { getElementById: () => null, createElement: () => ({}), head: { appendChild() {} } },
  });
  load(context, ['preview-backup.js', 'preview-seats.js']);
  const api = context.window.PreviewSeats;
  api.init({
    root, toast: message => notifications.push(message), now: () => clock,
    onChange(seats, beforeSeats) {
      writes.push(json(seats));
      beforeWrites.push(json(beforeSeats));
      if (mode === 'false') return false;
      if (mode === 'throw') throw new Error('disk quota exceeded');
      return true;
    },
  });
  function dispatch(type, dataset, value) {
    const control = { dataset, value, tagName: type === 'change' ? 'SELECT' : 'TEXTAREA' };
    control.closest = () => control;
    listeners.get(type)({ target: control, preventDefault() {} });
  }
  return {
    api, root, notifications, writes, beforeWrites,
    mode(value) { mode = value; },
    now(value) { clock = value; },
    snapshot() { return json(api.snapshot()); },
    click(action, extra = {}) { dispatch('click', { seatAction: action, ...extra }); },
    input(key, value) { dispatch('input', { seatInput: key }, value); },
    change(value) { dispatch('change', { seatInput: 'caseId' }, value); },
    submit(kind) { dispatch('submit', { seatForm: kind }); },
  };
}
const desk = h => h.snapshot().find(seat => seat.id === 'seat-desk');

test('a rejected completion write keeps both chains, history and the input draft; retry saves once', () => {
  const h = harness();
  h.click('select', { seatId: 'seat-desk' }); h.click('chain', { seatChain: 'aux' }); h.click('complete');
  h.input('task', '按约定开始阅读');
  const saved = h.snapshot();
  h.mode('false'); h.submit('complete');
  assert.deepEqual(h.snapshot(), saved);
  assert.match(h.root.innerHTML, /按约定开始阅读/);
  assert.match(h.root.innerHTML, /data-seat-form="complete"/);
  assert.ok(!h.notifications.includes('已记录完成'));
  assert.equal(h.writes.at(-1).find(seat => seat.id === 'seat-desk').aux.count, 3);
  assert.deepEqual(h.beforeWrites.at(-1), saved);
  h.mode('ok'); h.submit('complete');
  assert.equal(desk(h).main.count, 12); assert.equal(desk(h).aux.count, 3);
  assert.equal(desk(h).records.length, saved[0].records.length + 1);
  assert.equal(desk(h).records[0].type, 'reservation_success');
  assert.equal(desk(h).records[0].task, '按约定开始阅读');
  assert.equal(h.notifications.filter(text => text === '已记录完成').length, 1);
});

test('failed chain reset rolls back on persistence error and archives only the chosen chain on retry', () => {
  const h = harness();
  h.click('select', { seatId: 'seat-desk' }); h.click('chain', { seatChain: 'aux' }); h.click('issue');
  h.input('condition', '允许接工作电话'); h.submit('issue');
  const allowed = desk(h).cases[0];
  h.click('issue'); h.input('condition', '临时改变开始安排'); h.click('fail-review');
  const before = h.snapshot();
  h.mode('throw'); h.click('fail-confirm');
  assert.deepEqual(h.snapshot(), before);
  assert.match(h.root.innerHTML, /将清零预约链的 2 次成功记录/);
  assert.match(h.root.innerHTML, /临时改变开始安排/);
  assert.ok(!h.notifications.includes('已记录违规'));
  h.mode('ok'); h.click('fail-confirm');
  const after = desk(h);
  assert.equal(after.main.count, 12); assert.equal(after.aux.count, 0); assert.equal(after.aux.generation, 2);
  assert.deepEqual(after.cases[0], allowed);
  assert.equal(after.records[0].type, 'failed'); assert.equal(after.records[0].oldCount, 2);
  assert.equal(after.records[0].generation, 1);
  assert.deepEqual(h.snapshot().filter(seat => seat.id !== 'seat-desk'), before.filter(seat => seat.id !== 'seat-desk'));
});

test('current precedents forbid a contradictory failure and selection never crosses seats or chains', () => {
  const h = harness();
  h.click('select', { seatId: 'seat-desk' }); h.click('chain', { seatChain: 'aux' }); h.click('issue');
  h.input('condition', '允许接工作电话'); h.submit('issue');
  const before = h.snapshot();
  h.click('issue'); h.input('condition', ' 允许接工作电话 '); h.click('fail-review'); h.click('fail-confirm');
  assert.deepEqual(h.snapshot(), before);
  assert.ok(h.notifications.some(text => text.includes('允许判例')));
  h.input('condition', '书桌的预约链草稿'); h.click('fail-review');
  h.click('select', { seatId: 'seat-yoga' }); h.click('issue'); h.input('condition', '瑜伽垫的主链草稿');
  h.click('select', { seatId: 'seat-desk' });
  assert.match(h.root.innerHTML, /书桌的预约链草稿/);
  assert.match(h.root.innerHTML, /data-seat-chain="aux" aria-pressed="true"/);
  assert.ok(!h.root.innerHTML.includes('瑜伽垫的主链草稿'));
  assert.ok(!h.root.innerHTML.includes('将清零预约链的'));
  h.click('fail-confirm'); // The old review is invalid after changing seats.
  assert.deepEqual(h.snapshot(), before);
  h.click('select', { seatId: 'seat-desk' });
  assert.ok(!h.root.innerHTML.includes('ps-detail-head'));
});

test('failed new-seat and edit writes preserve drafts; successful edit records exact versions without changing counts', () => {
  const h = harness();
  h.click('add'); h.input('newName', '新阅读角'); h.input('newRule', '坐下后只读纸质书。');
  h.mode('false'); h.submit('new');
  assert.equal(h.snapshot().length, 3);
  assert.match(h.root.innerHTML, /新阅读角/); assert.match(h.root.innerHTML, /坐下后只读纸质书。/);
  h.mode('ok'); h.submit('new');
  assert.equal(h.snapshot().length, 4);
  const created = h.snapshot().find(seat => seat.name === '新阅读角');
  assert.equal(created.main.count, 0); assert.equal(created.aux.count, 0); assert.deepEqual(created.records, []);
  h.click('select', { seatId: 'seat-desk' }); h.click('edit');
  const before = desk(h);
  h.input('name', '安静的书桌'); h.input('rule', '坐下后先完成已经决定的一件事。');
  h.mode('throw'); h.submit('edit');
  assert.deepEqual(desk(h), before);
  assert.match(h.root.innerHTML, /安静的书桌/);
  h.mode('ok'); h.submit('edit');
  const after = desk(h);
  assert.equal(after.records[0].type, 'edited');
  assert.equal(after.records[0].before, before.name + '\n' + before.rule);
  assert.equal(after.records[0].after, '安静的书桌\n坐下后先完成已经决定的一件事。');
  assert.deepEqual(after.main, before.main); assert.deepEqual(after.aux, before.aux);
});

test('replace validates all data before changing state or drafts and never calls the persistence hook', () => {
  const h = harness();
  h.click('select', { seatId: 'seat-desk' }); h.click('edit'); h.input('rule', '尚未提交的编辑');
  h.click('chain', { seatChain: 'aux' });
  const saved = h.snapshot(), markup = h.root.innerHTML;
  const invalid = json(saved); invalid[1].main.count = -1;
  assert.throws(() => h.api.replace(invalid));
  assert.deepEqual(h.snapshot(), saved); assert.equal(h.root.innerHTML, markup);
  assert.equal(h.writes.length, 0);
  const invalidRecord = json(saved); invalidRecord[0].records[0].chain = 'sideways';
  assert.throws(() => h.api.replace(invalidRecord));
  assert.deepEqual(h.snapshot(), saved);
  assert.throws(() => h.api.init({ root: h.root, seats: invalid }));
  assert.deepEqual(h.snapshot(), saved); assert.equal(h.root.innerHTML, markup);
  h.api.replace(saved);
  assert.deepEqual(h.snapshot(), saved); assert.equal(h.writes.length, 0);
  assert.ok(!h.root.innerHTML.includes('ps-detail-head'));
  const outward = h.api.snapshot(); outward[0].rule = 'external mutation';
  assert.equal(desk(h).rule, saved[0].rule);
});

test('invalid clock refuses a record without losing the draft or calling storage', () => {
  const h = harness();
  assert.ok(h.snapshot().flatMap(seat => seat.records).every(record => record.at.slice(0, 10) < '2026-10-26'));
  h.click('select', { seatId: 'seat-desk' }); h.click('complete'); h.input('task', '待保存的手动完成');
  const before = h.snapshot(); h.now('not-a-date'); h.submit('complete');
  assert.deepEqual(h.snapshot(), before); assert.equal(h.writes.length, 0);
  assert.match(h.root.innerHTML, /待保存的手动完成/);
  assert.ok(!h.notifications.includes('已记录完成'));
  h.now('2026-10-26T04:00:00.000Z'); h.submit('complete');
  assert.equal(desk(h).main.count, 13); assert.equal(h.writes.length, 1);
});

test('automatic refresh preserves per-seat drafts, invalidates failure reviews and rejects stale rule edits', () => {
  const h = harness();
  h.click('select', { seatId: 'seat-desk' }); h.click('chain', { seatChain: 'aux' }); h.click('issue');
  h.input('condition', '尚未提交的预约链情况'); h.click('fail-review');
  assert.match(h.root.innerHTML, /将清零预约链的/);
  const refreshed = h.snapshot();
  refreshed[0].main.count++;
  refreshed[0].records.unshift({ id: 'other-tab-completion', at: '2026-10-26T04:00:00.000Z', type: 'completed', chain: 'main', generation: 1, task: '其他页面完成', note: '主链 13' });
  h.api.replace(refreshed, { preserveDrafts: true });
  assert.equal(desk(h).main.count, 13);
  assert.match(h.root.innerHTML, /尚未提交的预约链情况/);
  assert.match(h.root.innerHTML, /data-seat-chain="aux" aria-pressed="true"/);
  assert.ok(!h.root.innerHTML.includes('将清零预约链的'));
  h.click('fail-confirm'); assert.deepEqual(h.snapshot(), refreshed);
  h.click('edit'); h.input('rule', '本页面未保存的规则编辑');
  const changed = h.snapshot(), previousRule = changed[0].rule;
  changed[0].rule = '其他页面已经修改的规则';
  changed[0].records.unshift({ id: 'other-tab-edit', at: '2026-10-26T04:00:00.000Z', type: 'edited', chain: 'main', generation: 1, task: '', note: '修改启动规则', before: changed[0].name + '\n' + previousRule, after: changed[0].name + '\n' + changed[0].rule });
  h.api.replace(changed, { preserveDrafts: true });
  assert.match(h.root.innerHTML, /本页面未保存的规则编辑/);
  h.submit('edit');
  assert.deepEqual(h.snapshot(), changed);
  assert.equal(h.writes.length, 0);
  assert.ok(h.notifications.some(text => text.includes('内容已变化')));
});

test('imported names, rule text and IDs remain text in generated markup', () => {
  const h = harness(); const data = h.snapshot();
  data[0].id = 'id" autofocus onfocus="alert(1)';
  data[0].name = '<img src=x onerror="alert(1)">';
  data[0].rule = '</p><script>alert(1)</script>';
  h.api.replace(data); h.click('select', { seatId: data[0].id });
  assert.ok(!h.root.innerHTML.includes('<img'));
  assert.ok(!h.root.innerHTML.includes('<script>'));
  assert.match(h.root.innerHTML, /id&amp;quot;|id&quot;/);
  assert.match(h.root.innerHTML, /&lt;img/);
  assert.match(h.root.innerHTML, /&lt;script&gt;/);
  assert.equal(h.snapshot()[0].rule, data[0].rule);
});
