import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const scripts = new URL('../public/app/', import.meta.url);
function api() {
  const context = { window: {}, TextEncoder, Date, Intl, Set, Map, JSON, Error };
  vm.createContext(context);
  for (const name of ['preview-ledger.js', 'preview-backup.js']) vm.runInContext(fs.readFileSync(new URL(name, scripts), 'utf8'), context);
  return { B: context.window.PreviewBackup, L: context.window.PreviewLedger };
}
const plain = value => JSON.parse(JSON.stringify(value));
function dayAfter(day) { const date = new Date(day + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate() + 1); return date.toISOString().slice(0, 10); }
function makeNode(id = 'round-a', parent = null, dates = ['2026-10-20', '2026-10-21', '2026-10-22']) {
  return {
    id, name: '午后阅读', rule: '读完后复述一个观点。', direction: 'ability', related: [], parent,
    days: dates.length, activatedAt: '2026-10-20T09:00:00+08:00', changes: [], reflections: [],
    confirmations: dates.map((day, index) => ({ day, at: (index === 0 ? day : dayAfter(day)) + 'T09:00:00+08:00', ...(index === 0 ? { activation: true } : {}) })),
  };
}
function state(nodes = [makeNode()]) {
  return { date: '2026-10-26', nodes, archived: [], observations: [], seats: [], library: [], treeHistory: [], closedRounds: [], maintenance: { confirmedThrough: '2026-10-24', lastSubmittedOn: '2026-10-25', activationDates: [] } };
}
function empty(date = '2026-10-26') {
  return { ...state([]), date, maintenance: { confirmedThrough: '', lastSubmittedOn: null, activationDates: [], latestObservedDay: date, latestObservedAt: date + 'T10:00:00+08:00' } };
}
function ended(node = makeNode(), day = '2026-10-23') {
  return { ...node, archived: true, endedAt: day, recordedAt: '2026-10-26T09:00:00+08:00', reason: '维护中断，本轮结束', type: 'violate', lastConfirmedDate: '2026-10-22', elapsedCalendarDays: 4 };
}
function makeSeat() {
  return { id: 'seat-a', name: '书桌', rule: '只做预先决定的事。', task: '', main: { count: 1, generation: 1 }, aux: { count: 0, generation: 1 }, cases: [], records: [{ id: 'success-1', at: '2026-10-20T10:00:00+08:00', type: 'completed', chain: 'main', generation: 1, task: '', note: '主链 1' }] };
}

test('confirmed days derive from contiguous evidence, preserving unknown historical fields and input', () => {
  const { B } = api(); const input = state(); input.nodes[0].days = 999; input.extraEvidence = { memo: '保留原资料' };
  const before = JSON.stringify(input); const parsed = B.validate(input);
  assert.equal(parsed.nodes[0].days, 3); assert.equal(parsed.nodes[0].legacyDisplayedDays, 999);
  assert.equal(parsed.extraEvidence.memo, '保留原资料'); assert.equal(JSON.stringify(input), before);
  assert.deepEqual(plain(B.parse(B.serialize(parsed))), plain(parsed));
});

test('gaps, pre-activation, future and late backfilled confirmations reject atomically', () => {
  const { B } = api();
  for (const mutate of [
    node => node.confirmations.splice(1, 1),
    node => node.confirmations[0].day = '2026-10-19',
    node => node.confirmations[2].at = '2026-10-28T10:00:00+08:00',
    node => node.confirmations[1].at = '2026-10-24T10:00:00+08:00',
  ]) {
    const input = state(); mutate(input.nodes[0]); const before = JSON.stringify(input);
    assert.throws(() => B.validate(input)); assert.equal(JSON.stringify(input), before);
  }
});

test('missing legacy evidence stays unknown and never fabricates success', () => {
  const { B } = api(); const input = state(); delete input.nodes[0].confirmations; input.nodes[0].days = 42;
  const parsed = B.parse(JSON.stringify({ format: 'policy-tree-growth-preview', version: 1, ...input }));
  assert.equal(parsed.nodes[0].days, 0); assert.equal(parsed.nodes[0].legacyDisplayedDays, 42);
  assert.equal(parsed.nodes[0].legacyMaintenanceUnknown, true); assert.equal(parsed.nodes[0].confirmations.length, 0);
  assert.match(parsed.importNotice, /不补造/);
});

test('archive round trip keeps rule versions, reflections, hierarchy and observation content snapshots', () => {
  const { B } = api(); const archive = ended();
  archive.changes.push({ id: 'edit-a', at: '2026-10-21T10:00:00+08:00', before: '先读一段。', after: archive.rule });
  archive.reflections.push({ id: 'reflection-a', at: '2026-10-26T09:30:00+08:00', note: '把书放在手边。' });
  const input = state([]); input.archived = [archive];
  input.observations = [{ id: 'observation-a', direction: 'ability', date: '2026-10-22', content: '解释时更自然。', comparison: '', thread: 'thread-a', links: [{ ...archive, rule: '记录当时的旧正文。', changes: [] }] }];
  const output = B.parse(B.serialize(input));
  assert.equal(output.archived[0].days, 3); assert.equal(output.archived[0].changes[0].before, '先读一段。');
  assert.equal(output.archived[0].reflections[0].note, '把书放在手边。');
  assert.equal(output.observations[0].links[0].rule, '记录当时的旧正文。');
  assert.equal(output.closedRounds[0].id, archive.id);
});

test('same round keeps local rule while append-only changes, reflections and history survive merge', () => {
  const { B } = api(); const local = state(), incoming = state();
  local.nodes[0].rule = '本机当前正文。';
  incoming.nodes[0].changes = [{ id: 'older-edit', at: '2026-10-21T08:00:00+08:00', before: '更早正文。', after: '备份中的正文。' }];
  incoming.nodes[0].reflections = [{ id: 'new-reflection', at: '2026-10-24T08:00:00+08:00', note: '保留备份中的复盘。' }];
  incoming.treeHistory = [{ id: 'history-a', type: 'reflection', policyId: 'round-a', policyName: '午后阅读', at: '2026-10-24T08:00:00+08:00', note: '保留完整历史。' }];
  const output = B.merge(local, incoming);
  assert.equal(output.nodes[0].rule, '本机当前正文。'); assert.equal(output.nodes[0].changes.length, 1);
  assert.equal(output.nodes[0].reflections.length, 1); assert.equal(output.treeHistory.length, 1);
  const conflict = plain(incoming); conflict.treeHistory[0].note = '改写相同历史 ID';
  assert.throws(() => B.merge(output, conflict), /相同 ID/);
});

test('closed round wins over stale active backup without replacing terminal local content', () => {
  const { B } = api(); const local = state([]); local.archived = [ended()]; local.archived[0].rule = '结束时已封存的正文。';
  const stale = state(); stale.nodes[0].rule = '较旧的生效正文。';
  const output = B.merge(local, stale);
  assert.equal(output.nodes.length, 0); assert.equal(output.archived.length, 1);
  assert.equal(output.archived[0].rule, '结束时已封存的正文。');
  assert.equal(output.closedRounds.length, 1);
  const contradictory = plain(local); contradictory.archived[0].endedAt = '2026-10-24';
  assert.throws(() => B.merge(local, contradictory), /结束事实|结算事实/);
});

test('mixed parent termination, ended observation without archive and altered observation IDs reject', () => {
  const { B } = api(); const local = state([makeNode('parent'), makeNode('child', 'parent')]);
  const incoming = state([]); incoming.archived = [ended(makeNode('parent'))];
  assert.throws(() => B.merge(local, incoming), /父节点/);
  const invalid = state(); invalid.observations = [{ id: 'o', direction: 'ability', date: '2026-10-22', content: '原观察', comparison: '', thread: 't', links: [ended()] }];
  assert.throws(() => B.validate(invalid), /归档缺失/);
  const a = state([]); a.archived = [ended()]; a.observations = invalid.observations;
  const b = plain(a); b.observations[0].content = '更改原文';
  assert.throws(() => B.merge(a, b), /改写历史/);
});

test('truly empty replacement space restores maintenance progress; existing space retains local progress', () => {
  const { B } = api(); const backup = state();
  const restored = B.merge(empty(), backup); assert.equal(restored.maintenance.lastSubmittedOn, '2026-10-25');
  const occupied = empty(); occupied.seats = [makeSeat()];
  const output = B.merge(occupied, backup); assert.equal(output.maintenance.lastSubmittedOn, null);
  assert.ok(output.maintenance.activationDates.includes('2026-10-20'));
  assert.equal(output.maintenance.latestObservedDay, '2026-10-26');
});

test('only archived activation evidence still consumes its date and multiple trials reject', () => {
  const { B } = api(); const backup = state([]); backup.archived = [ended()];
  const output = B.merge(empty(), backup); assert.ok(output.maintenance.activationDates.includes('2026-10-20'));
  const a = state(), b = state();
  const trial = id => ({ id, name: '规则', rule: '执行规则', direction: 'ability', related: [], status: 'trial', trialDate: '2026-10-26' });
  a.library = [trial('trial-a')]; b.library = [trial('trial-b')];
  assert.throws(() => B.merge(a, b), /正在尝试/);
});

test('seat counts, failure generations and allowed precedents are internally consistent', () => {
  const { B } = api(); const input = makeSeat(); assert.equal(B.validateSeats([input])[0].main.count, 1);
  const badCount = plain(input); badCount.main.count = 5; assert.throws(() => B.validateSeats([badCount]), /成功次数/);
  const failed = plain(input); failed.records.unshift({ id: 'failed-1', at: '2026-10-21T10:00:00+08:00', type: 'failed', chain: 'main', generation: 1, task: '', note: '发生中断', oldCount: 1 }); failed.main = { generation: 2, count: 0 };
  assert.equal(B.validateSeats([failed])[0].main.generation, 2);
  const contradictory = plain(failed); contradictory.cases.push({ id: 'case-a', at: '2026-10-20T11:00:00+08:00', chain: 'main', generation: 1, condition: '发生中断' });
  contradictory.records.push({ id: 'allowed-a', at: '2026-10-20T11:00:00+08:00', type: 'allowed', chain: 'main', generation: 1, task: '', note: '发生中断' });
  assert.throws(() => B.validateSeats([contradictory]), /相矛盾/);
});

test('foreign seat history never disappears or silently changes the authoritative head', () => {
  const { B } = api(); const a = state([]), b = state([]); a.seats = [makeSeat()]; b.seats = [makeSeat()];
  b.seats[0].records.push({ id: 'success-2', at: '2026-10-21T10:00:00+08:00', type: 'completed', chain: 'main', generation: 1, task: '', note: '主链 2' }); b.seats[0].main.count = 2;
  const before = JSON.stringify(a); assert.throws(() => B.merge(a, b), /成功次数|分叉/); assert.equal(JSON.stringify(a), before);
  b.seats = [makeSeat()]; b.seats[0].records.push({ id: 'edited-a', at: '2026-10-21T10:00:00+08:00', type: 'edited', chain: 'main', generation: 1, task: '', note: '更早的修改', before: '旧名\n旧规则', after: '书桌\n只做预先决定的事。' });
  assert.equal(B.merge(a, b).seats[0].records.length, 2);
});

test('legacy formal/cloud migration preserves saved facts and counters without replaying pending or inventing activation', () => {
  const { B } = api(); const legacySeat = makeSeat(); legacySeat.main.count = 4; legacySeat.records = [];
  const raw = { schemaVersion: 1, settings: { timezone: 'Asia/Shanghai', locale: 'zh', inventoryReminders: false }, appliedOperationIds: [], policies: [{ id: 'legacy-returned', name: '旧规则', rule: '旧正文', status: 'returned', parentId: null, suggestedParentId: null, updatedAt: '2026-10-21T10:00:00+08:00', reminderTime: '' }], events: [], seats: [legacySeat] };
  const output = B.parse(JSON.stringify({ state: raw, pending: [{ type: 'activate', policyId: 'legacy-returned' }] }));
  assert.equal(output.nodes.length, 0); assert.equal(output.archived.length, 0);
  assert.equal(output.library[0].legacyActivationUnknown, true); assert.equal(output.seats[0].main.count, 4);
  assert.equal(output.seats[0].records.length, 0); assert.equal(output.seats[0].legacySeatBaseline.main.count, 4);
  assert.deepEqual(plain(output.legacySource), raw);
});

test('ledger missed-day closure round trips and rejects stale resurrection', () => {
  const { B, L } = api(); const local = state();
  const settled = L.settle(local, '2026-10-27T08:00:00+08:00');
  const saved = B.parse(B.serialize(settled));
  assert.equal(saved.nodes.length, 0); assert.equal(saved.archived[0].endedAt, '2026-10-25');
  assert.equal(Date.parse(saved.archived[0].recordedAt), Date.parse('2026-10-27T08:00:00+08:00'));
  assert.equal(saved.archived[0].confirmations.length, 3); assert.equal(saved.archived[0].days, 3);
  assert.equal(B.merge(saved, local).nodes.length, 0);
});

test('size, enums, impossible dates and damaged JSON reject before input mutation', () => {
  const { B } = api(); assert.throws(() => B.parse('{broken'), /无法解析/);
  assert.throws(() => B.parse(' '.repeat(20 * 1024 * 1024 + 1)), /20 MiB/);
  const input = state(); input.nodes[0].direction = ['ability']; assert.throws(() => B.validate(input), /方向/);
  const invalid = state(); invalid.nodes[0].activatedAt = '2026-02-30T10:00:00+08:00'; assert.throws(() => B.validate(invalid), /不存在/);
  const badProgress = state(); badProgress.maintenance.confirmedThrough = '2026-10-25'; assert.throws(() => B.validate(badProgress), /提交日期/);
});
