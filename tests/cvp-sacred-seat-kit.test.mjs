import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = new URL('../public/app/', import.meta.url);
const files = [
  'shared/text.js', 'shared/values.js', 'shared/ids.js', 'shared/seats.js',
  'shell/master-envelope.js', 'preview-store.js', 'shell/kit-registry.js', 'shell/sacred-seat-kit.js',
];

function harness({ stored = null } = {}) {
  const values = new Map();
  if (stored) values.set('policy-tree:sacred-seat:v1', stored);
  const localStorage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  const context = vm.createContext({
    window: {}, JSON, Object, Array, Set, Map, Error, Number, Date, Promise,
    localStorage, crypto: { randomUUID: () => 'seat-' + values.size + '-' + Math.random().toString(36).slice(2, 8) },
    document: { querySelector: () => null, createElement: () => ({ remove() {} }), body: { appendChild: node => node } },
    setTimeout, clearTimeout,
  });
  for (const file of files) vm.runInContext(readFileSync(new URL(file, app), 'utf8'), context);
  context.window.CvpWriter = { canWrite: () => true };
  const { CvpMasterEnvelope: envelope } = context.window;
  return { kit: context.window.SacredSeatKit, values, envelope, registry: context.window.CvpKitRegistry };
}

const plain = value => JSON.parse(JSON.stringify(value));
const seat = (id, overrides = {}) => ({
  id, name: id, rule: '规则', task: '',
  main: { count: 1, generation: 1 }, aux: { count: 0, generation: 1 },
  cases: [], records: [], ...overrides,
});
const payload = seats => ({ format: 'sacred-seat-backup', version: 1, seats });

test('the kit registers under the snake_case backup key and its own route', () => {
  const h = harness();
  assert.equal(h.kit.id, 'sacred_seat');
  assert.equal(h.kit.name, '神圣座位');
  assert.equal(h.kit.version, 'v1');
  assert.equal(h.registry.route(h.kit.id), '#/kit/sacred-seat');
});

test('an empty seat list says so, and a populated one counts with its top chain', () => {
  const h = harness();
  assert.deepEqual({ ...plain(h.kit.statusLine()) }, { alert: false, parts: [{ text: '还没有座位' }] });
  h.kit.validateAndImportData(payload([seat('a', { main: { count: 7, generation: 1 } }), seat('b')]));
  assert.deepEqual({ ...plain(h.kit.statusLine()) }, {
    alert: false,
    parts: [{ count: 2, text: '个座位' }, { label: '主链', count: 7, text: '次' }],
  });
});

test('a top count of zero is left unsaid instead of reported as #0', () => {
  const h = harness();
  h.kit.validateAndImportData(payload([seat('a', { main: { count: 0, generation: 1 } })]));
  assert.deepEqual({ ...plain(h.kit.statusLine()) }, { alert: false, parts: [{ count: 1, text: '个座位' }] });
});

test('a cleared chain is named on the row without changing the count', () => {
  const h = harness();
  h.kit.validateAndImportData(payload([
    seat('a', { main: { count: 0, generation: 2 }, records: [{ id: 'r1', at: '2026-11-01T02:00:00.000Z', type: 'failed', chain: 'main', generation: 1, task: '', note: '' }] }),
  ]));
  assert.deepEqual({ ...plain(h.kit.statusLine()) }, {
    alert: true,
    parts: [{ count: 1, text: '个座位' }, { text: '1 条链已清零' }],
  });
});

test('export returns a standalone payload, never the live array', () => {
  const h = harness();
  h.kit.validateAndImportData(payload([seat('a')]));
  const data = h.kit.exportData();
  assert.deepEqual({ format: data.format, version: data.version }, { format: 'sacred-seat-backup', version: 1 });
  data.seats[0].name = '改坏了';
  assert.equal(h.kit.statusLine().parts[0].count, 1);
  assert.equal(h.kit.exportData().seats[0].name, 'a');
});

test('a dry run reports counts and writes nothing', () => {
  const h = harness();
  const review = h.kit.validateAndImportData(payload([seat('a'), seat('b')]), { dryRun: true });
  assert.deepEqual({ ...review }, { seats: 2, total: 2 });
  assert.equal(h.values.has('policy-tree:sacred-seat:v1'), false);
});

test('committing writes an envelope v4 that names only this kit, with revision', () => {
  const h = harness();
  h.kit.validateAndImportData(payload([seat('a')]));
  const first = JSON.parse(h.values.get('policy-tree:sacred-seat:v1'));
  assert.equal(first.envelope_version, 4);
  assert.equal(first.app, 'cvp_kits_suite');
  assert.deepEqual([...first.active_kits], ['sacred_seat']);
  assert.equal(first.revision, 1);
  assert.equal(first.payload.sacred_seat.format, 'sacred-seat-backup');
  assert.equal(first.payload.sacred_seat.seats.length, 1);

  h.kit.validateAndImportData(payload([seat('b')]));
  const second = JSON.parse(h.values.get('policy-tree:sacred-seat:v1'));
  assert.equal(second.revision, 2, 'each save advances the revision the way Policy Tree does');
  assert.equal(second.payload.sacred_seat.seats.length, 2);
});

test('importing onto existing seats merges by id and keeps the local counter', () => {
  const h = harness();
  h.kit.validateAndImportData(payload([seat('a', { main: { count: 4, generation: 1 } })]));
  h.kit.validateAndImportData(payload([
    seat('a', { main: { count: 9, generation: 1 } }),
    seat('b'),
  ]));
  const saved = h.kit.exportData().seats;
  assert.deepEqual(saved.map(s => s.id).sort(), ['a', 'b']);
  assert.equal(saved.find(s => s.id === 'a').main.count, 4);
});

test('a payload from another format is refused rather than coerced', () => {
  const h = harness();
  assert.throws(() => h.kit.validateAndImportData({ format: 'policy-tree-backup', version: 3, seats: [seat('a')] }), /版本暂不支持/);
  assert.equal(h.values.has('policy-tree:sacred-seat:v1'), false);
});

test('an existing local record is read back through the envelope codec', () => {
  const h = harness();
  h.kit.validateAndImportData(payload([seat('a')]));
  const raw = h.values.get('policy-tree:sacred-seat:v1');
  const reopened = harness({ stored: raw });
  assert.equal(reopened.kit.statusLine().parts[0].count, 1);
});
