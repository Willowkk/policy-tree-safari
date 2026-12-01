import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = new URL('../public/app/', import.meta.url);
const context = vm.createContext({ window: {}, JSON, Object, Array, Set, Map, Error, Number, Date });
for (const file of ['shared/values.js', 'shared/seats.js']) {
  vm.runInContext(readFileSync(new URL(file, app), 'utf8'), context);
}
const Seats = context.window.CvpSeats;

const seat = (id, overrides = {}) => ({
  id, name: id, rule: '规则', task: '',
  main: { count: 1, generation: 1 }, aux: { count: 0, generation: 1 },
  cases: [], records: [], ...overrides,
});
const record = (id, note = '') => ({ id, at: '2026-11-01T02:00:00.000Z', type: 'completed', chain: 'main', generation: 1, task: '', note });

test('a seat carries both chains, unique ids and a bounded history', () => {
  assert.deepEqual(Seats.validate([seat('a')]).map(s => s.id), ['a']);
  assert.throws(() => Seats.validate([seat('a'), seat('a')]), /ID 重复/);
  assert.throws(() => Seats.validate([seat('a', { main: { count: 1, generation: 0 } })]), /代次/);
  assert.throws(() => Seats.validate([seat('a', { aux: undefined })]), /次数或代次/);
  assert.throws(() => Seats.validate([seat('a', { records: [{ ...record('r1'), type: 'unknown' }] })]), /历史内容/);
});

test('a record may not belong to a generation that does not exist yet', () => {
  const ahead = seat('a', { main: { count: 2, generation: 2 }, records: [{ ...record('r1'), generation: 3 }] });
  assert.throws(() => Seats.validate([ahead]), /所属链或代次/);
  const older = seat('a', { main: { count: 2, generation: 2 }, records: [{ ...record('r1'), generation: 2 }] });
  assert.deepEqual(Seats.validate([older]).map(s => s.id), ['a']);
});

test('a payload must carry the sacred-seat format and version', () => {
  assert.deepEqual(Seats.payload({ format: 'sacred-seat-backup', version: 1, seats: [] }).seats, []);
  assert.throws(() => Seats.payload({ format: 'policy-tree-backup', version: 3, seats: [] }), /版本暂不支持/);
  assert.throws(() => Seats.payload({ format: 'sacred-seat-backup', version: 2, seats: [] }), /版本暂不支持/);
});

test('merging keeps local counters and appends histories the other side brought', () => {
  const local = seat('a', { name: '本地名字', main: { count: 5, generation: 1 }, records: [record('r1')] });
  const incoming = seat('a', { name: '外来名字', main: { count: 9, generation: 1 }, records: [record('r2')] });
  const [merged] = Seats.merge([local], [incoming]);
  assert.equal(merged.name, '本地名字');
  assert.equal(merged.main.count, 5);
  assert.deepEqual(merged.records.map(r => r.id).sort(), ['r1', 'r2']);
});

test('merging adds seats the local record has never seen', () => {
  const merged = Seats.merge([seat('a')], [seat('b')]);
  assert.deepEqual(merged.map(s => s.id), ['a', 'b']);
});

test('the same record id with different content is a contradiction, not a merge', () => {
  assert.throws(() => Seats.merge([seat('a', { records: [record('r1', '本地')] })], [seat('a', { records: [record('r1', '外来')] })]), /内容不同/);
});

test('a cleared chain is reported so the Hub label can mention it', () => {
  const cleared = seat('a', {
    main: { count: 0, generation: 2 },
    records: [{ ...record('r1'), type: 'failed', generation: 1 }],
  });
  assert.equal(Seats.violatedChains(cleared), 1);
  assert.equal(Seats.violatedChains(seat('b')), 0);
});
