import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { load } from './helpers/scripts.mjs';

const ctx = vm.createContext({ window: {} });
load(ctx, ['shared/weekly-bingo.js']);
const B = ctx.window.CvpWeeklyBingo;
const plain = x => JSON.parse(JSON.stringify(x));
const eq = (a,b) => assert.deepEqual(plain(a),plain(b));
const start = '2026-12-07', next = '2026-12-14', key = '2026-W50', nextKey = '2026-W51';
const cell = (s,i,k = key) => s.weeks[k].cells[i];
const add = (s,i,input = {},day = start) => B.placeCell(s,B.getIsoWeekInfo(day).weekKey,i,{ title: '事项 ' + i,flavor:'chore',...input },day);
const board = n => Array.from({length:n}).reduce((s,_,i) => add(s,i),B.createInitialState());
const act = (s,fn,i,day = start,k = key) => B[fn](s,k,cell(s,i,k).cellId,day);
const done = (s,i) => act(s,'completeCell',i);
const ignite = (s,i) => act(s,'igniteCell',i);
const undo = (s,i) => act(s,'undoCellToday',i);
const resolve = (s,i,action,opts = {}) => B.resolveCarryoverItem(s,key,cell(s,i).cellId,action,opts,next);
function settle(s) {
  for (const c of s.weeks[key].cells) if (c && c.status !== 'done') s = resolve(s,c.slot,'drop');
  return B.settleWeekIfReady(s,key,next);
}

for (const [d,w,mon,sun] of [
  ['2026-12-31','2026-W53','2026-12-28','2027-01-03'], ['2027-01-01','2026-W53','2026-12-28','2027-01-03'],
  ['2025-12-29','2026-W01','2025-12-29','2026-01-04'], ['2027-01-04','2027-W01','2027-01-04','2027-01-10'],
  ['0099-01-05','0099-W02','0099-01-05','0099-01-11']
]) test('ISO week for '+d, () => eq(B.getIsoWeekInfo(d),{weekKey:w,startDay:mon,endDay:sun}));

test('strict Gregorian input, integer UTC day differences independent of DST', () => {
  assert.equal(B.parseBusinessDay('1970-01-01'),0);
  for (const d of ['0000-01-01','1900-02-29','2023-02-29','2026-04-31','2026-13-01','2026-1-01',null,0,'2026-12-07T01:00:00Z']) assert.throws(() => B.parseBusinessDay(d));
  assert.equal(B.diffBusinessDays('2024-03-01','2024-02-28'),2);
  assert.equal(B.diffBusinessDays('2026-03-07','2026-03-09'),-2);
});
test('fresh state and independent JSON round trip', () => {
  eq(B.createInitialState(),{schemaVersion:1,kitId:'weekly_bingo',pool:[],weeks:{},trace:[]});
  const s = undo(done(board(1),0),0); eq(B.validateState(plain(s)),s);
});
const mutations = {
  'kit id':s=>s.kitId='unknown', 'schema version':s=>s.schemaVersion=2,
  'duplicate slot':s=>s.weeks[key].cells[1].slot=0, 'invalid slot':s=>s.weeks[key].cells[0].slot=9,
  'flavor in trace and snapshot':s=>{s.trace[0].payload.flavor=s.pool[0].flavor=cell(s,0).flavor='other';},
  'unknown event':s=>s.trace[0].type='GUESSED', 'duplicate seq':s=>s.trace[1].seq=1,
  'invalid status':s=>cell(s,0).status='pending', 'missing slot':s=>s.weeks[key].cells.pop(),
  'fabricated line':s=>s.weeks[key].hitLines.push('R0'), 'event date':s=>s.trace[0].day='2026-02-30',
  'invalid directDone':s=>s.trace.at(-1).payload.directDone=false,
  'unexplained snapshot':s=>s.pool[0].title='改写', 'extra payload key':s=>s.trace[0].payload.extra=true
};
for (const [label,mutate] of Object.entries(mutations)) test('fail closed: '+label, () => {
  const s=plain(done(board(2),0)); mutate(s); const before=plain(s);
  assert.throws(()=>B.validateState(s)); assert.throws(()=>B.peekMetrics(s)); eq(before,s);
});
test('pool capture, edit, archive and place preserve original captured day', () => {
  const base=B.addPoolItem(B.createInitialState(),{itemId:'buy',title:'coat',flavor:'decision'},'2026-11-30');
  const edited=B.editPoolItem(base,'buy',{title:'买冬衣',firstStep:'量肩宽'},start);
  const s=B.placeCell(edited,key,5,'buy',start);
  assert.equal(cell(s,5).naggingDays,7); assert.equal(cell(s,5).firstStep,'量肩宽'); assert.equal(s.pool[0].status,'placed');
  assert.throws(()=>B.placeCell(s,key,2,'buy',start)); assert.throws(()=>B.archivePoolItem(s,'buy',start));
  assert.equal(B.archivePoolItem(base,'buy',start).pool[0].status,'archived'); assert.equal(base.pool[0].title,'coat');
});
test('planned business fields and empty slot editable; planned return or removal', () => {
  let s=board(2); const id=cell(s,0).cellId;
  assert.throws(()=>B.editCell(s,key,id,{slot:1},start));
  s=B.editCell(s,key,id,{slot:8,title:'源码',flavor:'deep',firstStep:'看入口',satisficingLine:'会画图',seriesTag:'vLLM'},start);
  assert.equal(cell(s,0),null); assert.equal(cell(s,8).cellId,id); assert.equal(s.pool[0].seriesTag,'vLLM');
  for(const [action,status] of [['return_to_pool','pooled'],['drop','archived']]) {
    const r=B.removePlannedCell(s,key,id,action,start); assert.equal(cell(r,8),null); assert.equal(r.pool[0].status,status);
  }
});
test('both completion paths, undo stack and trace remain accurate', () => {
  const base=board(1), i=ignite(base,0), d=done(i,0), x=done(base,0);
  assert.equal(d.trace.at(-1).payload.directDone,false); assert.equal(x.trace.at(-1).payload.directDone,true);
  for(const s of [d,x]) assert.equal(cell(s,0).ignitedDay,cell(s,0).completedDay);
  assert.equal(cell(undo(d,0),0).status,'ignited'); assert.equal(cell(undo(undo(d,0),0),0).status,'planned');
  const r=undo(x,0); assert.equal(cell(r,0).ignitedDay,null); assert.equal(r.trace.at(-1).payload.undoSeq,x.trace.at(-1).seq);
  eq(r.trace.slice(0,-1),x.trace); eq(B.validateState(x),x); assert.throws(()=>undo(r,0));
});
test('permanent slot lock survives undo; half lamp permits only line edits', () => {
  const i=ignite(board(1),0), id=cell(i,0).cellId;
  assert.equal(cell(B.editCell(i,key,id,{satisficingLine:'看到入口'},start),0).satisficingLine,'看到入口');
  assert.throws(()=>B.editCell(i,key,id,{title:'x'},start)); assert.throws(()=>B.editCell(done(i,0),key,id,{satisficingLine:'x'},start));
  for(const s of [i,done(i,0),undo(i,0)]) {
    assert.throws(()=>B.removePlannedCell(s,key,id,'drop',start)); assert.throws(()=>B.editCell(s,key,id,{slot:3},start));
  }
});
test('all eight line IDs in fixed order, including simultaneous four-line completion', () => {
  const ids=['R0','R1','R2','C0','C1','C2','D0','D1'];
  for(const [i,line] of B.BINGO_LINES.entries()) {
    const cells=Array(9).fill(null); for(const n of line) cells[n]={status:'done'};
    eq(B.computeHitLines(cells),[ids[i]]); cells[line[0]]={status:'ignited'}; eq(B.computeHitLines(cells),[]);
  }
  const s=[0,1,2,3,5,6,7,8].reduce(done,board(9)); assert.equal(s.weeks[key].hitLines.length,4);
  eq(done(s,4).weeks[key].hitLines,ids);
});
test('same-day undo removes the line but not the historical milestone; no next-day undo', () => {
  const s=[0,1,2].reduce(done,board(3)); eq(s.weeks[key].hitLines,['R0']);
  const r=undo(s,2); eq(r.weeks[key].hitLines,[]); eq(B.peekMetrics(r),B.peekMetrics(s)); eq(B.peekMetrics(done(r,2)),B.peekMetrics(s));
  assert.throws(()=>act(s,'undoCellToday',2,'2026-12-08'));
  const i=ignite(board(1),0), later=act(i,'completeCell',0,'2026-12-08');
  const back=act(later,'undoCellToday',0,'2026-12-08'); assert.equal(cell(back,0).ignitedDay,start); assert.throws(()=>act(back,'undoCellToday',0,'2026-12-08'));
});
test('nudge first appears at three business days, only for half lamps', () => {
  const s=ignite(done(board(3),0),1); eq(B.getNudgeCells(s.weeks[key],'2026-12-09'),[]);
  eq(B.getNudgeCells(s.weeks[key],'2026-12-10').map(c=>c.slot),[1]);
});
test('week rollover immediately freezes every normal write, even before settlement', () => {
  const s=ignite(board(2),0), c=cell(s,0).cellId, p=cell(s,1).cellId;
  for(const fn of [()=>B.placeCell(s,key,4,'missing',next),()=>B.igniteCell(s,key,p,next),()=>B.completeCell(s,key,c,next),
    ()=>B.editCell(s,key,c,{satisficingLine:'够用'},next),()=>B.removePlannedCell(s,key,p,'drop',next),()=>B.undoCellToday(s,key,c,next)]) assert.throws(fn);
  eq(B.getUnsettledPastWeeks(s,next),[{weekKey:key,pendingCellIds:[c,p]}]); eq(B.settleWeekIfReady(s,key,next),s);
});
test('three explicit rollover choices settle once, never mutate old cells', () => {
  const s=ignite(board(3),1), old=plain(s.weeks[key].cells); const a=resolve(s,0,'return_to_pool');
  assert.equal(a.pool[0].status,'pooled'); assert.equal(a.weeks[key].settledDay,null); assert.throws(()=>resolve(a,0,'drop'));
  const b=resolve(a,1,'carry_to_current',{slot:7}); assert.equal(cell(b,7,nextKey).itemId,cell(s,1).itemId);
  assert.equal(cell(b,7,nextKey).status,'planned'); assert.equal(cell(b,7,nextKey).naggingDays,7);
  assert.notEqual(cell(b,7,nextKey).cellId,cell(s,1).cellId);
  const c=resolve(b,2,'drop'); eq(c.weeks[key].cells,old); assert.equal(c.pool[2].status,'archived');
  assert.equal(c.weeks[key].settledDay,next); assert.equal(c.trace.at(-1).type,'WEEK_SETTLED'); eq(B.settleWeekIfReady(c,key,next),c);
  eq(B.getUnsettledPastWeeks(c,next),[]); eq(B.validateState(c),c);
});
test('full target board rejects carry atomically, keeping source pending', () => {
  let s=board(1); for(let n=0;n<9;n++) s=add(s,n,{},next);
  const before=plain(s); assert.throws(()=>resolve(s,0,'carry_to_current',{slot:8})); eq(s,before);
});
test('already complete past week can be explicitly settled, never early', () => {
  const s=done(board(1),0); assert.throws(()=>B.settleWeekIfReady(s,key,start));
  const r=B.settleWeekIfReady(s,key,next); assert.equal(r.weeks[key].settledDay,next); eq(B.settleWeekIfReady(r,key,next),r);
});
test('cold start hides all percentages at four, unlocks exactly at five, excludes current week', () => {
  const four=settle([0,1,2,3].reduce(done,board(4))),five=settle([0,1,2,3,4].reduce(done,board(5)));
  const a=B.computeStats(add(four,0,{},next),next), b=B.computeStats(five,next);
  assert.equal(a.settledCellCount,4); assert.equal(a.message,'样本积累中'); assert.equal(a.P_close,null); assert.equal(a.byFlavor.chore.P_ignite,null);
  assert.equal(b.coldStart,false); assert.equal(b.P_ignite,1); assert.equal(b.P_close,1); assert.equal(b.satisficingLift,null);
  assert.equal(B.computeStats(five,start).settledCellCount,0);
});
test('funnels, ignition-time line cohort including directDone, explicit subgroup and phase shares', () => {
  let s=B.createInitialState();
  for(const [i,flavor,line] of [[0,'decision','合身就买'],[1,'decision',null],[2,'deep','会画图'],[3,'deep',null],[4,'chore',null],[5,'deep',null]]) s=add(s,i,{flavor,satisficingLine:line});
  s=done(s,0); s=ignite(s,1); s=B.editCell(s,key,cell(s,1).cellId,{satisficingLine:'后补'},start);
  s=done(ignite(s,2),2); s=done(s,3); s=ignite(s,5);
  const r=B.computeStats(settle(s),next);
  assert.equal(r.P_ignite,5/6); assert.equal(r.P_close,3/5); assert.equal(r.P_close_with_line,1); assert.equal(r.P_close_without_line,1/3);
  assert.equal(r.satisficingLift,1-1/3); assert.equal(r.explicitCloseRate,1/3);
  assert.equal(r.phase0Share,1/3); assert.equal(r.phase1Share,2/3); assert.equal(r.byFlavor.deep.P_close,2/3);
  assert.equal(r.byFlavor.decision.satisficingLift,1); assert.equal(r.byFlavor.chore.P_close,null);
});
test('no ignitions: zero eligible denominators stay null', () => {
  const s=B.computeStats(settle(board(5)),next); assert.equal(s.P_ignite,0); assert.equal(s.P_close,null);
  assert.equal(s.satisficingLift,null); assert.equal(s.phase0Share,1); assert.equal(s.phase1Share,0);
});
test('monthly cohorts use week Monday, not completion month or settlement day', () => {
  const d='2027-01-01', k='2026-W53', later='2027-01-04';
  let s=B.addPoolItem(B.createInitialState(),{itemId:'old',title:'源码',seriesTag:'__proto__',flavor:'deep'},'2026-12-20');
  s=B.placeCell(s,k,0,'old',d); s=add(add(s,1,{seriesTag:'vLLM'},d),2,{seriesTag:'vLLM'},d);
  for(let i=0;i<3;i++) s=act(s,'completeCell',i,d,k);
  s=B.settleWeekIfReady(s,k,later); const months=B.computeStats(s,later).months; eq(Object.keys(months),['2026-12']);
  const m=months['2026-12']; eq(m.weeks,[k]); assert.equal(m.totalBingoLines,1); assert.equal(m.totalNaggingDays,12);
  assert.equal(m.bySeriesTag.vLLM,2); assert.equal(m.bySeriesTag['__proto__'],1);
});
test('milestones count all weeks in real time and never decrease or double-count on redo', () => {
  const zero={totalCellsIgnited:0,totalCellsDone:0,totalBingoLines:0,bestWeekBingoLines:0,fullBoardWeeks:0,activeWeeks:0};
  for(const s of [null,undefined,B.createInitialState()]) eq(B.peekMetrics(s),zero);
  let s=board(9); const snapshots=[B.peekMetrics(s)];
  for(let n=0;n<9;n++){ s=done(s,n); snapshots.push(B.peekMetrics(s)); }
  const full={totalCellsIgnited:9,totalCellsDone:9,totalBingoLines:8,bestWeekBingoLines:8,fullBoardWeeks:1,activeWeeks:1};
  eq(snapshots.at(-1),full); s=undo(s,4); eq(B.peekMetrics(s),full); s=done(s,4); eq(B.peekMetrics(s),full);
  s=B.settleWeekIfReady(s,key,next); s=act(add(s,0,{},next),'completeCell',0,next,nextKey); snapshots.push(B.peekMetrics(s));
  eq(snapshots.at(-1),{...full,totalCellsDone:10,totalCellsIgnited:10,activeWeeks:2});
  snapshots.slice(1).forEach((a,i)=>Object.keys(zero).forEach(k=>assert.ok(a[k]>=snapshots[i][k])));
});
test('historical union of lines is not simultaneous best or a full-board award', () => {
  let s=board(9); for(const line of B.BINGO_LINES) { for(const n of line) s=done(s,n); for(const n of line) s=undo(s,n); }
  const m=B.peekMetrics(s); assert.equal(m.totalBingoLines,8); assert.equal(m.bestWeekBingoLines,1); assert.equal(m.fullBoardWeeks,0); assert.equal(m.activeWeeks,1);
});
test('pure commands and views do not alias inputs; ID generation and replay are deterministic', () => {
  const s=board(1), before=plain(s), out=ignite(s,0); eq(out,ignite(s,0));
  out.trace[0].payload.title='different'; eq(s,before);
  const n=B.getNudgeCells(ignite(s,0).weeks[key],'2026-12-11'); n[0].title='different';
  B.computeStats(s,start); B.peekMetrics(s); eq(s,before);
});
test('an imported trace cannot separate the final rollover decision from settlement', () => {
  const s=plain(resolve(board(1),0,'drop')); s.trace.pop(); s.weeks[key].settledDay=null;
  assert.throws(()=>B.validateState(s),/结算/);
});
test('a persisted direct completion and same-day undo replay exactly', () => {
  const fields = {itemId:'coat',title:'买冬衣',firstStep:'量肩宽',satisficingLine:'合身且在预算内就买',flavor:'decision',seriesTag:null,capturedDay:start};
  const event = (seq,type,payload,weekKey = key) => ({seq,day:start,weekKey,type,payload});
  const example = {
    schemaVersion:1,kitId:'weekly_bingo',pool:[{...fields,status:'placed'}],
    weeks:{[key]:{startDay:start,endDay:'2026-12-13',lockedDay:start,settledDay:null,hitLines:[],
      cells:[{...fields,cellId:'c3',slot:0,placedDay:start,naggingDays:0,status:'planned',ignitedDay:null,completedDay:null},...Array(8).fill(null)]}},
    trace:[event(1,'POOL_ADDED',fields,null),event(2,'WEEK_OPENED',{}),event(3,'CELL_PLACED',{slot:0,itemId:'coat'}),
      event(4,'CELL_DONE',{cellId:'c3',directDone:true}),event(5,'CELL_UNDONE',{cellId:'c3',undoSeq:4})],
  };
  eq(B.validateState(example),example);
});
