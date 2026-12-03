import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { load } from './helpers/scripts.mjs';
import { element } from './helpers/dom.mjs';

const morning = '2026-12-03T03:23:00.000Z', key = 'policy-tree:local:v1';
const plain = x => JSON.parse(JSON.stringify(x));
// Only browser controls, ownership and the clock are doubles. Run the actual
// candidate/placement handlers, ledger, store, v4 codec and export on each boot.
async function boot(disk, clock) {
  const fields = new Map();
  function tag(name) {
    const n = element(name); n.style = {}; n.after = () => {}; n.querySelectorAll = () => [];
    n.querySelector = s => field(n.id + ' ' + s); return n;
  }
  function field(id) { if (!fields.has(id)) fields.set(id, tag('div')); return fields.get(id); }
  const workspace = tag('main'); workspace.querySelector = s => field(s.replace(/^#/, ''));
  workspace.appendChild = n => (fields.set(n.id, n), n);
  const document = { getElementById: () => workspace, createElement: tag, head: tag('head'), addEventListener() {} };
  const window = { addEventListener() {}, setInterval() {} };
  const context = vm.createContext({ window, document, CSS: { escape: x => x }, Intl, TextEncoder, EventTarget, Event,
    queueMicrotask, clearTimeout() {}, setTimeout() {}, requestAnimationFrame() {}, crypto: globalThis.crypto,
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [clock.at])); } static now() { return Date.parse(clock.at); } },
    FormData: class { constructor(f) { this.f = f; } get(k) { return this.f[k]; } getAll() { return []; } },
    localStorage: { getItem: k => disk.get(k) ?? null, setItem: (k,v) => disk.set(k,v) } });
  let owner = false;
  window.CvpWriter = { canWrite: () => owner, supported: () => true, frozen: () => false, pending: () => false,
    subscribe() {}, acquire: async () => { owner = true; return 'acquired'; } };
  load(context, ['preview-ledger.js','production-runtime.js','preview-store.js','preview-seed.js','preview-backup.js','production-ui.js','production-migration.js','shell/master-envelope.js','preview-core.js']);
  await Promise.resolve();
  const core = window.PreviewCore, dialog = fields.get('core-dialog');
  function click(coreAction, id) {
    const control = { dataset: { coreAction, id } };
    workspace.dispatch('click', { target: { closest: selector => selector === '[data-core-action]' ? control : null } });
    assert.equal(core.error()?.message, undefined);
  }
  function submit(kind, values) {
    const form = { dataset: { coreForm: kind }, ...values };
    dialog.querySelector = s => s === 'form' ? form : field(s);
    dialog.dispatch('submit',{preventDefault(){},target:form});
    assert.equal(core.error()?.message, undefined);
  }
  return {core, window, click, submit};
}
function seed(day, upgraded) {
  const start = '2026-12-01';
  const node = {id:'old',name:'已有国策',rule:'规则',direction:'ability',parent:null,reflections:[],activatedAt:start+'T13:00:00+08:00',days:1,
    confirmations:[{day:start,at:start+'T13:00:00+08:00',activation:true}]};
  const at = upgraded ? '2026-12-03T01:00:00.000Z' : '2026-12-02T08:00:00.000Z';
  if (upgraded) node.confirmations[0].maintenanceAt='2026-12-02T08:00:00.000Z';
  const submitted = upgraded ? '2026-12-02' : start;
  return JSON.stringify({format:'policy-tree-growth-local',version:3,revision:5,savedAt:at,state:{date:day,nodes:[node],archived:[],observations:[],maintenance:{armedOn:start,latestObservedAt:at,latestObservedDay:day,lastSubmittedOn:submitted,confirmedThrough:upgraded?start:'2026-11-30',activationDates:[start]}}});
}
for (const mode of ['empty','existing','midnight-upgrade']) test(`11:23 CST ${mode}: load → maintain → candidate → root → v4 write → export → cold read`,async()=>{
  const upgraded=mode==='midnight-upgrade', day=upgraded?'2026-12-03':'2026-12-02', prior=upgraded?'2026-12-02':'2026-12-01';
  const disk=new Map(), clock={at:morning}; if(mode!=='empty')disk.set(key,seed(day,upgraded));
  const {core,window,click,submit}=await boot(disk,clock); assert.equal(core.error(),null);
  if(mode!=='empty') { click('maintain');click('maintain');assert.equal(core.getStatusSummary().nightlyStatus,'confirmed'); }
  click('new-candidate');submit('candidate',{name:'新国策',rule:'合成回归数据',direction:'ability'});
  click('choose-candidate',core.snapshot().library[0].id);click('place-node');submit('activate',{parent:'__root__'});
  const persisted=JSON.parse(disk.get(key)); assert.equal(persisted.envelope_version,4);
  const s=persisted.payload.policy_tree, n=s.nodes.at(-1);assert.equal(n.parent,null);assert.equal(n.activatedAt,morning);
  assert.equal(n.confirmations[0].day,day);assert.equal(s.date,day);assert.equal(s.maintenance.latestObservedDay,day);
  assert.equal(s.maintenance.lastSubmittedOn,day);assert.equal(s.maintenance.confirmedThrough,prior);
  assert.deepEqual(s.maintenance.activationDates,mode==='empty'?[day]:['2026-12-01',day]);
  const exported=core.exportData(); const merged=window.PreviewBackup.merge(exported,exported);
  assert.deepEqual(plain(merged.nodes),s.nodes);assert.equal(core.error(),null);
  const reloaded=await boot(disk,clock);assert.equal(reloaded.core.error(),null);assert.deepEqual(plain(reloaded.core.snapshot().nodes),s.nodes);
  clock.at='2026-12-03T04:00:00.000Z';assert.equal(reloaded.core.beforeInteraction(),true);
  assert.equal(reloaded.core.getStatusSummary().dailyAllowanceLeft,upgraded?0:1);
  if (!upgraded) { reloaded.click('maintain');assert.equal(reloaded.core.snapshot().nodes.at(-1).confirmations[0].maintenanceOn,'2026-12-03'); }
});

test('11:23: legacy v2 written this morning migrates without erasing its original date or bytes', async () => {
  const state=JSON.parse(readFileSync(new URL('./fixtures/legacy/empty-state.json',import.meta.url),'utf8'));
  state.policies.push({id:'ready',name:'旧候选',rule:'原文',status:'ready',updatedAt:'2026-12-03T02:00:00Z'});
  const raw=JSON.stringify({format:'policy-tree-local',version:2,revision:8,savedAt:'2026-12-03T02:00:00Z',state});
  const disk=new Map([[key,raw]]), clock={at:morning};const {core,click,submit}=await boot(disk,clock);
  assert.equal(core.error(),null);assert.equal(core.snapshot().localMigration.originalRecord,raw);
  click('choose-candidate','ready');click('place-node');submit('activate',{parent:'__root__'});
  assert.equal((await boot(disk,clock)).core.exportData().nodes[0].confirmations[0].day,'2026-12-03');
});

test('11:23: morning archive and edit history round-trip; impossible event days and a reversed clock still fail closed',async()=>{
  const disk=new Map(), clock={at:morning};const {core,click,submit,window}=await boot(disk,clock);
  click('new-candidate');submit('candidate',{name:'回归',rule:'规则',direction:'ability'});
  click('choose-candidate',core.snapshot().library[0].id);submit('activate',{parent:'__root__'});
  const id=core.snapshot().nodes[0].id;click('edit-node',id);submit('edit-node',{dataset:{coreForm:'edit-node',id},rule:'修改',direction:'ability'});
  submit('reflect',{dataset:{coreForm:'reflect',id},note:'复盘'});
  submit('violate',{dataset:{coreForm:'violate',id},day:'2026-12-02',note:'留档'});
  const saved=core.exportData();assert.equal(saved.archived[0].recordedOn,'2026-12-02');
  assert.deepEqual(plain(window.PreviewBackup.parse(JSON.stringify(saved)).archived),plain(saved.archived));
  const altered=plain(saved);altered.archived[0].confirmations[0].registeredOn='2026-12-04';
  assert.throws(()=>window.PreviewBackup.validate(altered),/登记业务日/);
  const before=disk.get(key);clock.at='2026-12-03T03:22:00Z';assert.equal(core.beforeInteraction(),false);
  assert.equal(core.error().code,'CLOCK_REVERSED');assert.equal(disk.get(key),before);
});

test('narrow sheets reset the native modal max-width; content keeps its own safe-area inset',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const mobile=html.slice(html.indexOf('@media(max-width:600px)'));
  const rule=mobile.match(/\bdialog\{([^}]+)\}/)[1];
  for(const css of ['width:100%','max-width:none','margin:auto 0 0 0','inset-inline:0','box-sizing:border-box'])assert.ok(rule.split(';').includes(css),css);
  assert.match(mobile,/\.sheet\{[^}]*env\(safe-area-inset-bottom\)/);
  assert.match(readFileSync(new URL('../public/app/shell/dashboard.css',import.meta.url),'utf8'),/@media \(max-width: 600px\)\s*\{\s*\.cvp-dashboard \.cvpd-dialog\s*\{[^}]*env\(safe-area-inset-bottom\)/);
});
