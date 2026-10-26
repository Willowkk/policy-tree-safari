// Synthetic fixtures exported through the actual UI during the 2026-10-26 audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const context = { window: {}, Date, Intl, JSON, TextEncoder, Map, Set, Error };
vm.createContext(context);
for (const script of ['preview-ledger.js', 'preview-backup.js']) vm.runInContext(readFileSync(new URL('../public/app/' + script, import.meta.url), 'utf8'), context);
const { PreviewBackup: B, PreviewLedger: L } = context.window;
const plain = value => JSON.parse(JSON.stringify(value));
const load = name => B.parse(readFileSync(new URL('./fixtures/growth-audit/' + name + '.json', import.meta.url), 'utf8'));
const before = load('before-missed-maintenance');
const restored = load('restored-empty-space');
const ended = load('after-missed-maintenance');
const rebuilt = load('rebuilt-and-imported-old-backup');

test('UI empty-space restore preserves every collection and maintenance progress without mixing example data', () => {
  for (const key of ['nodes', 'archived', 'observations', 'seats', 'treeHistory', 'closedRounds', 'library', 'maintenance']) assert.deepEqual(plain(restored[key]), plain(before[key]), key);
});

test('UI missed-day settlement closes every direction with exact content, parent, versions, confirmations and reflection', () => {
  assert.equal(ended.nodes.length, 0);
  for (const node of before.nodes) {
    const archive = ended.archived.find(item => item.id === node.id);
    assert.ok(archive, node.id);
    for (const key of ['name', 'rule', 'parent', 'activatedAt', 'changes', 'reflections', 'confirmations', 'days']) assert.deepEqual(plain(archive[key]), plain(node[key]), node.id + ':' + key);
    assert.equal(archive.endedAt, '2026-10-25');
    assert.equal(archive.missedSubmissionDate, '2026-10-26');
    assert.equal(archive.recordedAt, '2026-10-26T16:00:00.000Z');
    assert.ok(ended.closedRounds.some(marker => marker.id === node.id));
  }
  assert.equal(ended.archived.length, 5);
});

test('UI post-closure observations retain historical snapshots and thread while both seat chains survive unchanged', () => {
  const followup = ended.observations.find(item => item.content.includes('本轮结束后继续观察'));
  const earlier = ended.observations.find(item => item.id === followup.previousId);
  assert.equal(followup.thread, earlier.thread);
  assert.equal(followup.links[0].id, 'retell');
  assert.equal(followup.links[0].archived, true);
  assert.deepEqual(plain(ended.seats), plain(before.seats));
  assert.equal(ended.seats[0].main.count, 12);
  assert.equal(ended.seats[0].aux.count, 3);
  assert.equal(ended.nodes.length, 0);
});

test('UI rebuilt round has a new identity and day one; repeated old-file merge cannot revive closed identities or refund quota', () => {
  assert.equal(rebuilt.nodes.length, 1);
  const fresh = rebuilt.nodes[0];
  assert.notEqual(fresh.id, 'retell');
  assert.equal(fresh.previousRoundId, 'retell');
  assert.equal(fresh.sourcePolicyId, 'retell');
  assert.equal(fresh.days, 1);
  assert.ok(rebuilt.maintenance.activationDates.includes('2026-10-27'));
  const merged = L.settle(B.merge(rebuilt, before), '2026-10-26T16:00:00.000Z');
  assert.deepEqual(plain(merged.nodes.map(node => node.id)), [fresh.id]);
  assert.equal(merged.archived.length, 5);
  assert.equal(merged.closedRounds.length, 5);
  const roundTrip = B.parse(B.serialize(merged));
  for (const key of ['nodes', 'archived', 'observations', 'seats', 'closedRounds', 'treeHistory', 'library', 'maintenance']) assert.deepEqual(plain(roundTrip[key]), plain(merged[key]), key);
});
