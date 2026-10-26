import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({ window: {}, JSON, Object, Error, Array });
vm.runInContext(readFileSync(new URL('../public/app/preview-seed.js', import.meta.url), 'utf8'), context);
const Seed = context.window.PreviewSeed;
const clone = value => JSON.parse(JSON.stringify(value));
function example() {
  return {
    date: '2026-10-26',
    nodes: [{ id: 'current', name: '阅读', days: 1, rule: '复述一个观点' }],
    archived: [{ id: 'ended', name: '旧阅读', endedAt: '2026-10-20' }],
    library: [{ id: 'candidate', name: '走动', status: 'ready' }],
    observations: [{ id: 'note', content: '表达更自然了', links: [{ id: 'ended', rule: '旧内容' }] }],
    seats: [{ id: 'desk', main: { count: 2, generation: 1 }, aux: { count: 1, generation: 1 } }],
    treeHistory: [{ id: 'activation', type: 'activated', day: '2026-10-26' }],
    closedRounds: [{ id: 'ended', endedAt: '2026-10-20', reason: '违反' }],
    maintenance: { confirmedThrough: '2026-10-24', lastSubmittedOn: '2026-10-25', armedOn: '2026-10-15', activationDates: ['2026-10-26'], latestObservedDay: '2026-10-26', latestObservedAt: '2026-10-26T04:00:00Z' },
    unrelatedPreviewHint: 'not copied into an empty restore',
  };
}

test('mark copies the normalized example and object-key order does not alter its fact fingerprint', () => {
  const original = example(), before = JSON.stringify(original);
  const seed = Seed.mark(original);
  assert.equal(JSON.stringify(original), before);
  assert.equal(original.previewSeed, undefined);
  assert.equal(Seed.isPristine(seed), true);
  const reordered = clone(seed);
  reordered.nodes[0] = { rule: seed.nodes[0].rule, days: 1, name: '阅读', id: 'current' };
  reordered.seats[0].main = { generation: 1, count: 2 };
  assert.equal(Seed.isPristine(reordered), true);
  reordered.nodes[0].rule = 'modified outside the original';
  assert.equal(seed.nodes[0].rule, '复述一个观点');
  assert.equal(Seed.isPristine(reordered), false);
});

test('observed clock, current date and view changes leave an untouched example restorable', () => {
  const seed = clone(Seed.mark(example()));
  seed.date = '2026-10-27';
  seed.maintenance.latestObservedDay = '2026-10-27';
  seed.maintenance.latestObservedAt = '2026-10-27T00:00:00Z';
  seed.view = { selected: 'presence', growthOpen: true };
  assert.equal(Seed.isPristine(seed), true);
});

test('every factual collection and maintenance commitment prevents replacement, including a completed archive', () => {
  const seed = clone(Seed.mark(example()));
  for (const field of ['nodes', 'archived', 'library', 'observations', 'seats', 'treeHistory', 'closedRounds']) {
    const changed = clone(seed); changed[field].push({ id: `new-${field}` });
    assert.equal(Seed.isPristine(changed), false, field);
    assert.throws(() => Seed.emptyForRestore(changed), /不能当作未使用示例替换/);
  }
  for (const [field, value] of Object.entries({ confirmedThrough: '2026-10-25', lastSubmittedOn: '2026-10-26', armedOn: '2026-10-16', activationDates: ['2026-10-26', '2026-10-27'] })) {
    const changed = clone(seed); changed.maintenance[field] = value;
    assert.equal(Seed.isPristine(changed), false, field);
  }
  const closed = clone(seed); closed.archived.push(closed.nodes.shift());
  assert.equal(Seed.isPristine(closed), false);
  assert.throws(() => Seed.emptyForRestore(closed));
  const reordered = clone(seed); reordered.maintenance.activationDates = ['2026-10-27', '2026-10-26'];
  const indexed = clone(seed); indexed.maintenance.activationDates = ['2026-10-26', '2026-10-27'];
  assert.notEqual(Seed.mark(reordered).seedFingerprint, Seed.mark(indexed).seedFingerprint);
});

test('changed removes example authorization even for an import with identical visible facts', () => {
  const seed = Seed.mark(example()), before = JSON.stringify(seed);
  const used = Seed.changed(seed);
  assert.equal(used.previewSeed, undefined); assert.equal(used.seedFingerprint, undefined);
  assert.equal(Seed.isPristine(used), false);
  assert.throws(() => Seed.emptyForRestore(used));
  assert.equal(JSON.stringify(seed), before);
  used.nodes[0].name = '另一个名称';
  assert.equal(seed.nodes[0].name, '阅读');
});

test('empty restore strips all example data and commitments while preserving only the observed clock boundary', () => {
  const seed = Seed.mark(example()), before = JSON.stringify(seed);
  const empty = clone(Seed.emptyForRestore(seed));
  for (const field of ['nodes', 'archived', 'library', 'observations', 'seats', 'treeHistory', 'closedRounds']) assert.deepEqual(empty[field], []);
  assert.equal(empty.date, '2026-10-26');
  assert.deepEqual(empty.maintenance, { confirmedThrough: '', lastSubmittedOn: null, activationDates: [], latestObservedDay: '2026-10-26', latestObservedAt: '2026-10-26T04:00:00Z' });
  assert.equal(empty.previewSeed, undefined); assert.equal(empty.seedFingerprint, undefined);
  assert.equal(empty.unrelatedPreviewHint, undefined);
  assert.equal(Seed.isPristine(empty), false);
  assert.equal(JSON.stringify(seed), before);
  assert.equal(Seed.isPristine({ ...clone(seed), seedFingerprint: 'forged-or-stale' }), false);
});
