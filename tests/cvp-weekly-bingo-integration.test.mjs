import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { load } from './helpers/scripts.mjs';
import { element, dashboardRoot } from './helpers/dom.mjs';

const at = '2026-12-07T08:00:00Z', day = '2026-12-07', week = '2026-W50';
const keys = ['policy-tree:local:v1', 'policy-tree:sacred-seat:v1', 'policy-tree:weekly-bingo:v1'];
const plain = x => JSON.parse(JSON.stringify(x));
const scripts = [...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/<script src="%BASE_URL%app\/([^"]+)"><\/script>/g)]
  .map(m => m[1]).filter(file => !['shared/text.js','shared/values.js','shared/ids.js','shared/clock.js','production-pwa.js'].includes(file));

async function boot(disk = new Map()) {
  let clock = at, lockAllowed = true, failKey = null, failAlways = false;
  const writes = [], fields = new Map(), home = dashboardRoot(), host = element(), content = element();
  const tag = name => {
    const node = element(name);
    node.style = {}; node.after = () => {}; node.querySelectorAll = () => [];
    node.querySelector = s => field(node.id + ' ' + s);
    return node;
  };
  function field(id) { if (!fields.has(id)) fields.set(id, tag('div')); return fields.get(id); }
  const tree = tag('main');
  tree.querySelector = s => field(s.replace(/^#/, ''));
  tree.appendChild = n => (fields.set(n.id,n),n);
  const ids = { 'cvp-dashboard': home, 'cvp-kit-host': host, 'cvp-kit-content': content, 'policy-tree-workspace': tree };
  const document = { getElementById: id => ids[id] ?? field(id), createElement: tag, createTextNode: textContent => ({textContent}), head: tag('head'), addEventListener() {}, removeEventListener() {} };
  const listeners = {};
  const window = { location: {hash:'#/'}, addEventListener: (type,f) => (listeners[type] ||= []).push(f), removeEventListener() {}, setInterval() {}, clearInterval() {}, scrollTo() {} };
  const localStorage = {
    getItem: k => disk.get(k) ?? null,
    setItem(k,v) { writes.push(k); if (k === failKey) { if (!failAlways) failKey = null; throw Error('injected write failure'); } disk.set(k,v); },
    removeItem(k) { writes.push(k); disk.delete(k); },
  };
  const navigator = { locks: { request: async (_name, _opts, fn) => { await Promise.resolve(); return fn(lockAllowed ? {} : null); } } };
  const context = vm.createContext({ window, document, navigator, localStorage, history:{state:null,replaceState(){}}, CSS:{escape:x=>x},
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [clock])); } static now() { return Date.parse(clock); } },
    Intl, TextEncoder, EventTarget, Event, queueMicrotask, clearTimeout() {}, setTimeout() {}, requestAnimationFrame() {}, crypto:globalThis.crypto });
  load(context, scripts);
  await new Promise(resolve => setImmediate(resolve));
  const B = window.CvpWeeklyBingo, kit = window.WeeklyBingoKit;
  const select = home.field('file');
  async function inspect(payload) {
    const text = typeof payload === 'string' ? payload : window.CvpMasterEnvelope.serialize(payload, at);
    select.files = [{ name:'backup.json', size:Buffer.byteLength(text), text: async () => text }];
    select.dispatch('change');
    await new Promise(resolve => setImmediate(resolve));
    return home.field('review').open;
  }
  function confirm() { home.field('confirm').click(); }
  function payload() { return JSON.parse(window.CvpShell.exportBackup()).payload; }
  function withWeekly(state) { return { format:'weekly-bingo-backup', version:1, ...state }; }
  function weekly(title='源码') { const s = B.placeCell(B.createInitialState(),week,0,{title,flavor:'deep',seriesTag:'vLLM'},day); return B.completeCell(s,week,s.weeks[week].cells[0].cellId,day); }
  function go(hash) { window.location.hash=hash; for (const fn of listeners.hashchange || []) fn(); }
  return { B, kit, window, disk, home, inspect, confirm, payload, withWeekly, weekly, writes, go,
    fail(k,always=false) { failKey=k; failAlways=always; },
    setTime(t) { clock=t; }, release() { lockAllowed=false; window.CvpWriter.release(); },
  };
}
const seat = {id:'desk',name:'书桌',rule:'专注读一段',task:'',main:{count:1,generation:1},aux:{count:0,generation:1},cases:[],records:[{
  id:'s1',at,type:'completed',chain:'main',generation:1,task:'',note:'读完',
}]};
function fixture(h) {
  const p = h.payload();
  p.policy_tree.library.push({id:'candidate',name:'候选',rule:'每天练习',direction:'ability',status:'ready'});
  p.sacred_seat.seats.push(seat);
  p.weekly_bingo = h.withWeekly(h.weekly());
  return p;
}

for (const existing of [false,true]) test(`old v4 import leaves weekly ${existing ? 'raw bytes and trace' : 'key absent'} untouched`, async () => {
  const h = await boot();
  if (existing) h.kit.validateAndImportData(h.withWeekly(h.weekly()));
  const p = fixture(h), before = h.disk.get(keys[2]), writes = h.writes.length;
  delete p.weekly_bingo;
  assert.equal(await h.inspect(p),true);
  assert.equal(h.writes.length,writes,'dry run never writes a key');
  h.confirm();
  assert.equal(h.home.field('review').open,false);
  assert.equal(h.disk.get(keys[2]),before);
  assert.ok(!h.writes.slice(writes).includes(keys[2]));
});

test('three-kit v4 round trip into a clean profile preserves payload, trace, and derived metrics', async () => {
  const src = await boot(), p = fixture(src);
  assert.equal(await src.inspect(p),true); src.confirm();
  const backup = src.window.CvpShell.exportBackup(), expected = JSON.parse(backup).payload;
  assert.equal(expected.policy_tree.library[0].id,'candidate'); assert.equal(expected.sacred_seat.seats[0].id,'desk');
  const target = await boot(); assert.equal(await target.inspect(backup),true); target.confirm();
  assert.deepEqual(target.payload(),expected);
  assert.deepEqual(plain(target.kit.peekMetrics()),plain(src.kit.peekMetrics()));
  const raw = JSON.parse(target.disk.get(keys[2]));
  assert.deepEqual(raw.active_kits,['weekly_bingo']); assert.equal(raw.revision,1); assert.equal(raw.payload.weekly_bingo.schemaVersion,1);
  assert.deepEqual((await boot(target.disk)).payload(),expected);
});

for (const failing of keys) test(`global rollback restores raw bytes and live kits when ${failing} fails`, async () => {
  const h = await boot();
  h.kit.validateAndImportData(h.withWeekly(h.B.createInitialState()));
  const p = fixture(h);
  // Write bingo first so failures in other kits exercise reloading its stale cache.
  assert.equal(await h.inspect({weekly_bingo:p.weekly_bingo,sacred_seat:p.sacred_seat,policy_tree:p.policy_tree}),true);
  const before = [...h.disk].sort(), tree = plain(h.window.PreviewCore.snapshot());
  h.fail(failing); h.confirm();
  assert.match(h.home.field('reviewError').textContent,/回滚/);
  assert.deepEqual([...h.disk].sort(),before);
  assert.deepEqual(plain(h.window.PreviewCore.snapshot()),tree);
  assert.deepEqual(plain(h.window.SacredSeatKit.exportData().seats),[]);
  assert.equal(h.kit.peekMetrics().totalCellsDone,0);
  assert.equal(h.kit.exportData().trace.length,0);
  // Retry from the same review, including formerly absent keys.
  h.confirm(); assert.equal(h.kit.peekMetrics().totalCellsDone,1); assert.equal(h.window.SacredSeatKit.exportData().seats.length,1);
});

for (const [name, mutate] of Object.entries({
  'schema version': p => p.schemaVersion=2,
  'outer tag pollution': p => p.envelope_version=4,
  'unknown format': p => p.format='policy-tree-backup',
  'contradictory trace': p => p.trace.at(-1).payload.directDone=false,
  'snapshot pollution': p => p.weeks[week].cells[0].format='weekly-bingo-backup',
})) test(`fail closed without any writes: ${name}`, async () => {
  const h = await boot(); h.kit.validateAndImportData(h.withWeekly(h.weekly()));
  const p = fixture(h); mutate(p.weekly_bingo);
  const before = [...h.disk], count = h.writes.length;
  assert.equal(await h.inspect(p),false); h.confirm();
  assert.deepEqual([...h.disk],before); assert.equal(h.writes.length,count);
});

test('malformed on-disk JSON is never read as empty or overwritten by a valid import', async () => {
  const h = await boot(); h.disk.set(keys[2],'{broken');
  const before = [...h.disk]; assert.throws(() => h.kit.peekMetrics());
  assert.throws(() => h.kit.validateAndImportData(h.withWeekly(h.weekly())),/JSON|parse|property/);
  assert.deepEqual([...h.disk],before);
});

test('prefix merge preserves newer local data and refuses forks; dry runs need no write lock', async () => {
  const h = await boot(), initial = h.weekly();
  h.kit.validateAndImportData(h.withWeekly(initial));
  const newer = h.B.addPoolItem(initial,{title:'后记',flavor:'chore'},day);
  h.kit.validateAndImportData(h.withWeekly(newer));
  const bytes = h.disk.get(keys[2]); h.kit.validateAndImportData(h.withWeekly(initial));
  assert.equal(h.disk.get(keys[2]),bytes);
  assert.throws(() => h.kit.validateAndImportData(h.withWeekly(h.weekly('另一条历史'))),/分叉/);
  h.release(); assert.equal(h.kit.validateAndImportData(h.withWeekly(initial),{dryRun:true}).events,newer.trace.length);
  assert.throws(() => h.kit.validateAndImportData(h.withWeekly(initial)),/只读/);
  assert.equal(h.disk.get(keys[2]),bytes);
});

test('Hub summary and exports do not initialize an empty weekly board', async () => {
  const h = await boot();
  assert.equal(h.window.CvpKitRegistry.route('weekly_bingo'),'#/kit/weekly-bingo');
  assert.ok(h.home.field('kits').children.some(n => n.dataset.kit === 'weekly_bingo'));
  assert.equal(h.kit.getStatusSummary().lines,0); assert.equal(h.payload().weekly_bingo.trace.length,0);
  assert.ok(!h.disk.has(keys[2]));
});
