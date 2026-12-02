import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { load } from './helpers/scripts.mjs';

const context = vm.createContext({ window: {}, Date, Intl, TextEncoder });
load(context, ['preview-ledger.js']);
const ledger = context.window.PreviewLedger;
const plain = value => JSON.parse(JSON.stringify(value));
const copy = plain;
const at = day => `${day}T12:00:00+08:00`;
function node(id, start, dates, parent = null) {
  return {
    id, name: `示例 ${id}`, rule: `这轮 ${id} 的完整规则。`, direction: 'ability', related: [], parent,
    activatedAt: `${start}T09:00:00+08:00`, days: 99,
    confirmations: dates.map(day => ({ day, at: `${day}T21:00:00+08:00`, ...(day === start ? { activation: true } : {}) })),
    changes: [{ at: `${start}T10:00:00+08:00`, before: '修改前完整规则。', after: `这轮 ${id} 的完整规则。` }],
    reflections: [{ at: `${start}T18:00:00+08:00`, note: '本轮自己的复盘。' }],
    extra: { preserved: true },
  };
}
function fixture() {
  const root = node('root', '2026-10-20', ['2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24']);
  const child = node('child', '2026-10-23', ['2026-10-23', '2026-10-24'], 'root');
  const sibling = node('sibling', '2026-10-24', ['2026-10-24']);
  const old = { ...node('old', '2026-10-13', ['2026-10-13', '2026-10-14']), days: 2, archived: true, endedAt: '2026-10-15', recordedAt: at('2026-10-15'), reason: '更早的一轮已结束' };
  return {
    date: '2026-10-25', nodes: [root, child, sibling], archived: [old], library: [],
    observations: [{ id: 'observation', direction: 'ability', date: '2026-10-23', content: '这是一条事实观察。', comparison: '以前仍然困难。', thread: 'observation', links: [{ ...copy(root), rule: '观察当时的旧规则原文。' }] }],
    treeHistory: [{ id: 'raw-event', type: 'chosen', at: at('2026-10-20'), note: '原始事件不删除。' }],
    seats: [{ id: 'desk', name: '书桌', rule: '专注工作。', main: { count: 12, generation: 1 }, aux: { count: 2, generation: 1 }, cases: [{ id: 'case', condition: '允许的情况。' }], records: [{ id: 'record', note: '完整座位历史。' }] }],
    maintenance: { confirmedThrough: '2026-10-24', lastSubmittedOn: '2026-10-25', activationDates: ['2026-10-20', '2026-10-23', '2026-10-24'], latestObservedDay: '2026-10-25', latestObservedAt: '2026-10-25T09:00:00+08:00' },
    unrelatedFutureField: { retain: 'all' },
  };
}
function deepFreeze(value) { if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); } return value; }

test('business days change at Shanghai noon, validate real dates and shift across months', () => {
  assert.equal(ledger.today('2026-10-25T15:59:59Z'), '2026-10-25');
  assert.equal(ledger.today('2026-10-25T16:00:00Z'), '2026-10-25', '00:00 CST no longer turns the day over');
  assert.equal(ledger.today('2026-10-26T03:59:59Z'), '2026-10-25', '11:59:59 CST is still the previous day');
  assert.equal(ledger.today('2026-10-26T04:00:00Z'), '2026-10-26', '12:00 CST turns the day over');
  assert.equal(ledger.dayOf('2026-10-25T16:30:00Z', 'UTC'), '2026-10-25');
  assert.equal(ledger.dayOf('2026-10-26 00:30'), '2026-10-25', 'an early morning label belongs to the previous day');
  assert.equal(ledger.dayOf('2026-10-26 12:00'), '2026-10-26');
  assert.equal(ledger.shiftDay('2026-11-01', -1), '2026-10-31');
  assert.equal(ledger.shiftDay('2028-02-28', 1), '2028-02-29');
  assert.throws(() => ledger.shiftDay('2026-02-30', 1), error => error.code === 'INVALID_DATE');
  assert.throws(() => ledger.today(null), error => error.code === 'INVALID_DATE');
});

test('only distinct consecutive confirmation dates count; calendar passage adds no success', () => {
  const current = fixture().nodes[0];
  assert.equal(ledger.confirmedDays(current, '2026-10-26'), 5);
  assert.equal(ledger.confirmedDays(current, '2030-01-01'), 5);
  current.confirmations = [{ day: '2026-10-20' }, { day: '2026-10-20' }, { day: '2026-10-22' }];
  assert.equal(ledger.confirmedDays(current, '2026-10-26'), 1);
  current.legacyMaintenanceUnknown = true;
  current.confirmations = [{ day: '2026-10-22' }, { day: '2026-10-23' }, { day: '2026-10-25' }];
  assert.equal(ledger.confirmedDays(current, '2026-10-26'), 2);
});

test('the pending day remains available until midnight without growing any node', () => {
  const input = deepFreeze(fixture());
  const result = ledger.settle(input, '2026-10-26T23:59:59+08:00');
  assert.equal(result.nodes.length, 3);
  assert.deepEqual(Array.from(result.nodes, item => item.days), [5, 2, 1]);
  assert.equal(result.archived.length, 1);
  assert.equal(result.maintenance.confirmedThrough, '2026-10-24');
  assert.equal(input.nodes[0].days, 99);
});

test('00:00 and 11:59:59 no longer trigger settlement; 12:00 does', () => {
  const input = fixture();
  for (const when of ['2026-10-27T00:00:00+08:00', '2026-10-27T11:59:59+08:00']) {
    const result = ledger.settle(input, when);
    assert.equal(result.nodes.length, 3, when + ' still belongs to 10-26');
    assert.equal(result.archived.length, 1, when + ' archives nothing new');
  }
  const closed = ledger.settle(input, '2026-10-27T12:00:00+08:00');
  assert.equal(closed.nodes.length, 0, 'noon turns the day over and the missed day settles');
  assert.equal(closed.archived.length, 4);
});

test('the upgrade window clamps instead of reporting a reversed clock', () => {
  const input = fixture();
  // Written this morning under the old midnight rule: it claims 10-26 while the
  // wall clock is still 10-26 and the noon rule says 10-25.
  input.maintenance.latestObservedDay = '2026-10-26';
  input.maintenance.latestObservedAt = '2026-10-26T09:00:00+08:00';
  const result = ledger.settle(input, '2026-10-26T10:00:00+08:00');
  assert.equal(result.nodes.length, 3, 'nothing is archived during the clamp');
  assert.equal(result.maintenance.latestObservedDay, '2026-10-26', 'the stored day is kept, not pushed back');
});

test('a real clock reversal is still rejected, and so is a reversal that only looks like the upgrade window', () => {
  const input = fixture();
  input.maintenance.latestObservedDay = '2026-10-26';
  input.maintenance.latestObservedAt = '2026-10-26T09:00:00+08:00';
  assert.throws(() => ledger.settle(input, '2026-10-25T10:00:00+08:00'), error => error.code === 'CLOCK_REVERSED');

  const farther = fixture();
  farther.maintenance.latestObservedDay = '2026-10-28';
  farther.maintenance.latestObservedAt = '2026-10-28T09:00:00+08:00';
  assert.throws(() => ledger.settle(farther, '2026-10-27T10:00:00+08:00'), error => error.code === 'CLOCK_REVERSED');
});

test('one missed full day closes the whole tree with complete immutable archives and exact dates', () => {
  const input = deepFreeze(fixture()), before = JSON.stringify(input);
  const result = ledger.settle(input, '2026-10-27T12:00:00+08:00');
  assert.equal(result.nodes.length, 0);
  assert.equal(result.archived.length, 4);
  assert.equal(result.closedRounds.length, 3);
  assert.equal(result.library.length, 3);
  assert.deepEqual(plain(result.archived[0]), plain(input.archived[0]));
  assert.deepEqual(plain(result.seats), plain(input.seats));
  assert.deepEqual(plain(result.unrelatedFutureField), plain(input.unrelatedFutureField));
  const root = result.archived.find(item => item.id === 'root');
  assert.equal(root.endedAt, '2026-10-25');
  assert.equal(root.recordedAt, '2026-10-27T04:00:00.000Z');
  assert.equal(root.missedSubmissionDate, '2026-10-26');
  assert.equal(root.triggeredByMissingDate, '2026-10-25');
  assert.equal(root.lastConfirmedDate, '2026-10-24');
  assert.equal(root.days, 5);
  assert.equal(root.confirmedMaintenanceDays, 5);
  assert.equal(root.elapsedCalendarDays, 6);
  assert.deepEqual(plain(root.changes), plain(input.nodes[0].changes));
  assert.deepEqual(plain(root.confirmations), plain(input.nodes[0].confirmations));
  assert.deepEqual(plain(root.reflections), plain(input.nodes[0].reflections));
  assert.equal(result.archived.find(item => item.id === 'child').parent, 'root');
  assert.equal(result.treeHistory[0].id, 'raw-event');
  const failure = result.treeHistory.find(item => item.type === 'missed_maintenance');
  assert.deepEqual(Array.from(failure.affectedIds).sort(), ['child', 'root', 'sibling']);
  assert.equal(failure.snapshots.length, 3);
  assert.equal(result.observations[0].links[0].rule, '观察当时的旧规则原文。');
  assert.equal(result.observations[0].links[0].archived, true);
  assert.equal(JSON.stringify(input), before);
  assert.ok(result.library.every(item => item.id !== item.sourceRoundId));
});

test('many missed days settle once and reload/empty maintenance cannot undo or repeat closure', () => {
  const first = ledger.settle(fixture(), at('2026-11-05'));
  const oldArchive = JSON.stringify(first.archived), oldHistory = JSON.stringify(first.treeHistory);
  const again = ledger.settle(first, at('2026-11-06'));
  assert.equal(JSON.stringify(again.archived), oldArchive);
  assert.equal(JSON.stringify(again.treeHistory), oldHistory);
  assert.equal(again.closedRounds.length, 3);
  const attempted = ledger.maintain(again, '2026-11-06T13:00:00+08:00');
  assert.equal(attempted.nodes.length, 0);
  assert.equal(attempted.treeHistory.filter(item => item.type === 'maintained').length, 0);
  assert.equal(attempted.maintenance.confirmedThrough, '2026-10-24');
});

test('a successful maintenance grows exactly one date and repeats are idempotent', () => {
  const input = deepFreeze(fixture());
  const result = ledger.maintain(input, at('2026-10-26'));
  assert.deepEqual(Array.from(result.nodes, item => item.days), [6, 3, 2]);
  assert.equal(result.maintenance.confirmedThrough, '2026-10-25');
  assert.equal(result.maintenance.lastSubmittedOn, '2026-10-26');
  assert.equal(result.treeHistory.filter(item => item.type === 'maintained').length, 1);
  const repeated = ledger.maintain(result, '2026-10-26T13:00:00+08:00');
  assert.deepEqual(plain(repeated.nodes), plain(result.nodes));
  assert.deepEqual(plain(repeated.treeHistory), plain(result.treeHistory));
});

test('clicking maintenance after expiry settles failure and never backfills the missing day', () => {
  const result = ledger.maintain(fixture(), at('2026-10-27'));
  assert.equal(result.nodes.length, 0);
  assert.equal(result.treeHistory.filter(item => item.type === 'maintained').length, 0);
  assert.equal(result.maintenance.confirmedThrough, '2026-10-24');
  assert.ok(result.archived.filter(item => item.type === 'missed_maintenance').every(item => item.confirmations.every(record => record.day !== '2026-10-25')));
});

test('manual violation after expiry cannot avoid the required whole-tree settlement', () => {
  const result = ledger.closeRounds(fixture(), ['root'], { endedAt: '2026-10-27', recordedAt: at('2026-10-27'), reason: '仅处理某个分支' });
  assert.equal(result.nodes.length, 0);
  const missed = result.treeHistory.filter(item => item.type === 'missed_maintenance');
  assert.equal(missed.length, 1);
  assert.deepEqual(Array.from(missed[0].affectedIds).sort(), ['child', 'root', 'sibling']);
  assert.equal(result.treeHistory.filter(item => item.type === 'violate').length, 0);
});

test('a later activation never receives an end date before its own start during whole-tree closure', () => {
  const input = fixture();
  input.nodes.push(node('late', '2026-10-26', ['2026-10-26']));
  const result = ledger.settle(input, at('2026-10-27'));
  const late = result.archived.find(item => item.id === 'late');
  assert.equal(late.endedAt, '2026-10-26');
  assert.equal(late.triggeredByMissingDate, '2026-10-25');
  assert.equal(late.missedSubmissionDate, '2026-10-26');
  assert.equal(late.days, 1);
  assert.equal(late.elapsedCalendarDays, 1);
});

test('a 00:30 activation belongs to the previous logical day, a midday one does not', () => {
  const input = fixture();
  input.nodes.push({ ...node('legacy-midnight', '2026-10-25', []), activatedAt: '2026-10-25T16:30:00Z', legacyTimezone: 'UTC', legacyMaintenanceUnknown: true });
  const confirmed = ledger.maintain(input, at('2026-10-26'));
  const current = confirmed.nodes.find(item => item.id === 'legacy-midnight');
  assert.equal(current.days, 1, '00:30 CST on the 26th is logical 10-25, so that day can still be confirmed');
  assert.equal(current.confirmations.length, 1);
  const ended = ledger.settle(input, at('2026-10-27')).archived.find(item => item.id === 'legacy-midnight');
  assert.equal(ended.endedAt, '2026-10-25', 'it started on the 25th and never got past the first missed day');
  assert.equal(ended.triggeredByMissingDate, '2026-10-25');
});

test('activation day maintenance retains its original fact and cannot count the same day twice', () => {
  const input = fixture(); input.archived = [];
  input.nodes = [node('new', '2026-10-26', ['2026-10-26'])];
  input.maintenance = { confirmedThrough: '2026-10-25', lastSubmittedOn: '2026-10-26', armedOn: '2026-10-26', activationDates: ['2026-10-26'] };
  const originalAt = input.nodes[0].confirmations[0].at;
  const first = ledger.maintain(input, at('2026-10-27'));
  assert.equal(first.nodes[0].days, 1);
  assert.equal(first.nodes[0].confirmations.length, 1);
  assert.equal(first.nodes[0].confirmations[0].at, originalAt);
  assert.equal(first.nodes[0].confirmations[0].maintenanceAt, '2026-10-27T04:00:00.000Z');
  const next = ledger.maintain(first, at('2026-10-28'));
  assert.equal(next.nodes[0].days, 2);
  assert.equal(next.nodes[0].confirmations.length, 2);
});

test('manual parent violation closes descendants, preserves siblings and is irreversible by round ID', () => {
  const input = deepFreeze(fixture()), before = JSON.stringify(input);
  const result = ledger.closeRounds(input, ['root'], { endedAt: '2026-10-26', recordedAt: at('2026-10-26'), reason: '本人记录违反', sourceId: 'root', note: '真实的违反说明。' });
  assert.deepEqual(Array.from(result.nodes, item => item.id), ['sibling']);
  assert.equal(result.archived.find(item => item.id === 'root').returnKind, 'direct');
  assert.equal(result.archived.find(item => item.id === 'child').returnKind, 'dependent');
  assert.equal(result.archived.find(item => item.id === 'child').returnSourceId, 'root');
  assert.equal(result.treeHistory.at(-1).note, '真实的违反说明。');
  const repeated = ledger.closeRounds(result, ['root'], { endedAt: '2026-10-26', recordedAt: '2026-10-26T13:00:00+08:00', reason: '再次点击' });
  assert.deepEqual(plain(repeated.archived), plain(result.archived));
  assert.deepEqual(plain(repeated.treeHistory), plain(result.treeHistory));
  assert.equal(JSON.stringify(input), before);
});

test('returned templates retain stable policy identity and the immediately preceding round', () => {
  const input = fixture();
  input.nodes[0].sourcePolicyId = 'original-policy';
  input.nodes[1].legacyPolicy = { id: 'legacy-policy' };
  const result = ledger.closeRounds(input, input.nodes.map(item => item.id), { endedAt: '2026-10-26', recordedAt: at('2026-10-26'), reason: '本轮结束' });
  assert.equal(result.library.find(item => item.sourceRoundId === 'root').sourcePolicyId, 'original-policy');
  assert.equal(result.library.find(item => item.sourceRoundId === 'child').sourcePolicyId, 'legacy-policy');
  assert.equal(result.library.find(item => item.sourceRoundId === 'sibling').sourcePolicyId, 'sibling');
  assert.ok(result.library.every(item => item.id !== item.sourceRoundId));
});

test('backdated violations cannot rewrite confirmed success or predate affected child activations', () => {
  const input = deepFreeze(fixture()), before = JSON.stringify(input);
  assert.throws(() => ledger.closeRounds(input, ['root'], { endedAt: '2026-10-24', recordedAt: at('2026-10-26') }), error => error.code === 'CONTRADICTORY_HISTORY');
  const unknown = copy(input); unknown.nodes.forEach(item => item.confirmations = []);
  assert.throws(() => ledger.closeRounds(unknown, ['root'], { endedAt: '2026-10-22', recordedAt: at('2026-10-26') }), error => error.code === 'INVALID_DATE');
  assert.equal(JSON.stringify(input), before);
});

test('clock rollback blocks same-day and cross-day rewinds without changing any data', () => {
  const observed = ledger.settle(fixture(), at('2026-10-26')), before = JSON.stringify(observed);
  assert.throws(() => ledger.settle(observed, '2026-10-26T11:59:59+08:00'), error => error.code === 'CLOCK_REVERSED');
  assert.throws(() => ledger.maintain(observed, at('2026-10-25')), error => error.code === 'CLOCK_REVERSED');
  assert.equal(JSON.stringify(observed), before);
});

test('unknown legacy days are not manufactured; first explicit evidence stays separate', () => {
  const input = fixture();
  input.nodes = [{ ...node('legacy', '2026-10-10', []), days: 90, legacyDisplayedDays: 90, legacyMaintenanceUnknown: true }];
  input.maintenance = { confirmedThrough: '', lastSubmittedOn: null, activationDates: ['2026-10-10'] };
  const observed = ledger.settle(input, at('2026-10-26'));
  assert.equal(observed.nodes[0].days, 0);
  assert.equal(observed.nodes[0].legacyDisplayedDays, 90);
  assert.equal(observed.maintenance.armedOn, '2026-10-26');
  assert.equal(observed.archived.length, 1);
  const confirmed = ledger.maintain(observed, '2026-10-26T13:00:00+08:00');
  assert.equal(confirmed.nodes[0].days, 1);
  assert.deepEqual(Array.from(confirmed.nodes[0].confirmations, item => item.day), ['2026-10-25']);
  assert.equal(confirmed.nodes[0].legacyDisplayedDays, 90);
});

test('empty trees are not penalized; a new armed epoch does not inherit the old inactive gap', () => {
  const empty = ledger.settle(fixture(), at('2026-10-27'));
  const idle = ledger.settle(empty, at('2026-11-05'));
  assert.equal(idle.archived.length, empty.archived.length);
  idle.nodes = [node('fresh', '2026-11-05', ['2026-11-05'])];
  idle.maintenance.armedOn = '2026-11-05';
  idle.maintenance.lastSubmittedOn = '2026-11-05';
  idle.maintenance.confirmedThrough = '2026-11-04';
  const newRound = ledger.maintain(idle, at('2026-11-06'));
  assert.equal(newRound.nodes.length, 1);
  assert.equal(newRound.nodes[0].days, 1);
  assert.equal(newRound.archived.length, empty.archived.length);
});

test('an inconsistent confirmation gap cannot be silently repaired by one click', () => {
  const input = fixture(); input.nodes[0].confirmations = input.nodes[0].confirmations.slice(0, 3);
  const before = JSON.stringify(input);
  assert.throws(() => ledger.maintain(input, at('2026-10-26')), error => error.code === 'CONFIRMATION_GAP');
  assert.equal(JSON.stringify(input), before);
});

test('a stale active copy of a closed round is rejected instead of resurrected', () => {
  const input = fixture(); input.closedRounds = [{ id: 'root', endedAt: '2026-10-24', recordedAt: at('2026-10-25'), reason: '旧轮次已结束', type: 'violate' }];
  assert.throws(() => ledger.settle(input, at('2026-10-26')), error => error.code === 'ROUND_ALREADY_CLOSED');
});

test('settled archives and closed markers survive the actual preview JSON backup contract', () => {
  load(context, ['preview-backup.js']);
  const input = {
    date: '2026-10-25', nodes: [node('integration', '2026-10-23', ['2026-10-23', '2026-10-24'])],
    archived: [], observations: [], seats: [], library: [], treeHistory: [],
    maintenance: { confirmedThrough: '2026-10-24', lastSubmittedOn: '2026-10-25', activationDates: ['2026-10-23'] },
  };
  const settled = ledger.settle(input, '2026-10-27T12:00:00+08:00');
  const restored = context.window.PreviewBackup.parse(context.window.PreviewBackup.serialize(settled));
  assert.equal(restored.nodes.length, 0);
  assert.equal(restored.archived.length, 1);
  assert.equal(restored.closedRounds.length, 1);
  assert.equal(restored.archived[0].days, 2);
  assert.equal(restored.archived[0].endedAt, '2026-10-25');
  assert.equal(restored.archived[0].recordedAt, '2026-10-27T04:00:00.000Z');
  assert.deepEqual(plain(restored.archived[0].changes), plain(input.nodes[0].changes));
  assert.deepEqual(plain(restored.archived[0].reflections), plain(input.nodes[0].reflections));
});
