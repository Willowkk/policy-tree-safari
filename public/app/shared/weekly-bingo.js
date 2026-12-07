/* Weekly Bingo domain. Commands and import validation use the same event reducer.
   Only the private replay projection is mutable. No DOM, store or wall clock. */
(function () {
  'use strict';
  const KIT_ID = 'weekly_bingo';
  const clock = window.CvpClock;
  const BINGO_LINES = Object.freeze([[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]].map(Object.freeze));
  const LINE_IDS = ['R0','R1','R2','C0','C1','C2','D0','D1'];
  const fields = ['title', 'firstStep', 'satisficingLine', 'flavor', 'seriesTag'];
  const flavors = ['chore', 'decision', 'deep'];
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const clone = value => JSON.parse(JSON.stringify(value));
  function need(condition, message) { if (!condition) throw new Error('周度破冰板：' + message); }
  function shape(obj, required, optional = []) {
    need(obj && typeof obj === 'object' && !Array.isArray(obj) && Object.prototype.toString.call(obj) === '[object Object]' &&
      required.every(k => own(obj, k)) && Object.keys(obj).every(k => required.includes(k) || optional.includes(k)), '字段结构不符');
  }
  function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Object.prototype.toString.call(a) !== Object.prototype.toString.call(b)) return false;
    const keys = Object.keys(a);
    return (!Array.isArray(a) || a.length === b.length) && keys.length === Object.keys(b).length && keys.every(k => own(b,k) && same(a[k],b[k]));
  }
  const text = v => typeof v === 'string' && !!v.trim();
  function slot(n) { need(Number.isInteger(n) && n >= 0 && n < 9, '槽位应在 0..8'); return n; }
  function checkFields(obj, keys) {
    for (const k of keys) {
      const v = obj[k];
      need(k === 'flavor' ? flavors.includes(v) : (text(v) || (k !== 'title' && v === null)), k + ' 无效');
    }
  }
  function parseBusinessDay(day) {
    clock.calendar(day);
    need(day.slice(0,4) !== '0000', '公历年份从 0001 开始');
    return Date.parse(day + 'T00:00:00Z') / clock.DAY_MS;
  }
  function diffBusinessDays(later, earlier) { return parseBusinessDay(later) - parseBusinessDay(earlier); }
  function dayAt(n) {
    const day = new Date(n * clock.DAY_MS).toISOString().split('T')[0];
    parseBusinessDay(day);
    return day;
  }
  const monday = n => n - ((n + 3) % 7 + 7) % 7;
  function getIsoWeekInfo(day) {
    const start = monday(parseBusinessDay(day));
    const year = dayAt(start + 3).slice(0,4);
    const week = 1 + (start - monday(parseBusinessDay(year + '-01-04'))) / 7;
    return { weekKey: year + '-W' + String(week).padStart(2,'0'), startDay: dayAt(start), endDay: dayAt(start + 6) };
  }
  function computeHitLines(cells) {
    need(Array.isArray(cells) && cells.length === 9, '棋盘必须有九个槽位');
    return LINE_IDS.filter((_, i) => BINGO_LINES[i].every(n => cells[n]?.status === 'done'));
  }
  const createInitialState = () => ({ schemaVersion: 1, kitId: KIT_ID, pool: [], weeks: {}, trace: [] });
  const zero = () => ({ totalCellsIgnited: 0, totalCellsDone: 0, totalBingoLines: 0, bestWeekBingoLines: 0, fullBoardWeeks: 0, activeWeeks: 0 });
  function context() {
    return { state: createInitialState(), items: new Map(), history: new Map(), resolved: new Set(), records: new Map(), metrics: zero() };
  }
  function locate(week, id) {
    const cell = week?.cells.find(c => c && c.cellId === id);
    need(cell, '格子不存在'); return cell;
  }
  function pooled(ctx, id) {
    const item = ctx.items.get(id); need(item?.status === 'pooled', '事项不在念叨池'); return item;
  }
  function place(ctx, week, item, n, e) {
    need(week && !week.cells[slot(n)], '目标槽位不可用');
    const record = ctx.records.get(getIsoWeekInfo(e.day).weekKey);
    need(!record.placed.has(item.itemId), '同一事项本周已落位');
    record.placed.add(item.itemId);
    const cellId = 'c' + e.seq;
    week.cells[n] = { ...item, cellId, slot: n, status: 'planned', placedDay: e.day, ignitedDay: null, completedDay: null,
      naggingDays: Math.max(0, diffBusinessDays(e.day,item.capturedDay)) };
    ctx.history.set(cellId, { locked: false, stack: [] });
    item.status = 'placed';
  }
  function recordProgress(ctx, week, record, cell, done) {
    const m = ctx.metrics;
    if (!record.ignited.has(cell.cellId)) { record.ignited.add(cell.cellId); m.totalCellsIgnited++; }
    if (!done) return;
    if (!record.done.size) m.activeWeeks++;
    if (!record.done.has(cell.cellId)) { record.done.add(cell.cellId); m.totalCellsDone++; }
    week.hitLines = computeHitLines(week.cells);
    for (const line of week.hitLines) if (!record.lines.has(line)) { record.lines.add(line); m.totalBingoLines++; }
    m.bestWeekBingoLines = Math.max(m.bestWeekBingoLines, week.hitLines.length);
    if (!record.full && week.hitLines.length === 8) { record.full = true; m.fullBoardWeeks++; }
  }
  function pending(ctx, week) { return week.cells.filter(c => c && c.status !== 'done' && !ctx.resolved.has(c.cellId)); }

  // Every accepted event rebuilds both the snapshot and the auxiliary evidence
  // (undo stack, entry cohort, permanent locks and distinct lifetime records).
  function apply(ctx, e) {
    shape(e,['seq','day','weekKey','type','payload']);
    const s = ctx.state, p = e.payload, key = e.weekKey, today = getIsoWeekInfo(e.day);
    const last = s.trace[s.trace.length - 1];
    need(e.seq === s.trace.length + 1 && (!last || e.day >= last.day), '事件序号或逻辑日倒退');
    if (['POOL_ADDED','POOL_EDITED','POOL_ARCHIVED'].includes(e.type)) {
      need(key === null, '池事件不能指向周盘');
      if (e.type === 'POOL_ADDED') {
        shape(p,['itemId','capturedDay',...fields]); checkFields(p,fields);
        need(text(p.itemId) && !ctx.items.has(p.itemId) && p.capturedDay === e.day, '重复 ID 或捕获日不符');
        const item = { ...p, status: 'pooled' }; ctx.items.set(p.itemId,item); s.pool.push(item);
      } else {
        shape(p,e.type === 'POOL_EDITED' ? ['itemId','patch'] : ['itemId']);
        const item = pooled(ctx,p.itemId);
        if (e.type === 'POOL_ARCHIVED') item.status = 'archived';
        else patchFields(item,p.patch,fields);
      }
    } else if (e.type === 'WEEK_OPENED') {
      shape(p,[]); need(key === today.weekKey && !own(s.weeks,key), '不能重复或跨周开盘');
      const { startDay, endDay } = today;
      s.weeks[key] = { startDay, endDay, lockedDay: e.day, settledDay: null, cells: Array(9).fill(null), hitLines: [] };
      ctx.records.set(key,{ placed: new Set(), ignited: new Set(), done: new Set(), lines: new Set(), full: false });
    } else {
      need(typeof key === 'string' && own(s.weeks,key), '周盘不存在');
      const week = s.weeks[key];
      need(week.settledDay === null, '周盘已结算');
      if (e.type === 'WEEK_SETTLED' || e.type === 'ROLLOVER_CHOSEN') {
        need(key < today.weekKey, '只可处理过期周盘');
        if (e.type === 'WEEK_SETTLED') {
          shape(p,[]); need(!pending(ctx,week).length, '仍有未处理格'); week.settledDay = e.day;
        } else {
          shape(p,p.action === 'carry_to_current' ? ['cellId','action','slot'] : ['cellId','action']);
          const c = locate(week,p.cellId), item = ctx.items.get(c.itemId);
          need(c.status !== 'done' && !ctx.resolved.has(c.cellId), '格子已完成或已处理');
          if (p.action === 'carry_to_current') place(ctx,s.weeks[today.weekKey],item,p.slot,e);
          else { need(['return_to_pool','drop'].includes(p.action), '未知去向'); item.status = p.action === 'drop' ? 'archived' : 'pooled'; }
          ctx.resolved.add(c.cellId);
        }
      } else {
        need(key === today.weekKey, '旧周棋盘已冻结');
        if (e.type === 'CELL_PLACED') {
          shape(p,['slot','itemId']); place(ctx,week,pooled(ctx,p.itemId),p.slot,e);
        } else {
          const c = locate(week,p.cellId), h = ctx.history.get(c.cellId), item = ctx.items.get(c.itemId);
          if (e.type === 'CELL_EDITED' || e.type === 'LINE_SET') {
            shape(p,['cellId','patch']);
            need(e.type === 'LINE_SET' ? c.status === 'ignited' : c.status === 'planned', '当前状态不可如此编辑');
            const allowed = c.status === 'ignited' ? ['satisficingLine'] : fields.concat('slot');
            shape(p.patch,[],allowed); need(Object.keys(p.patch).length, '空编辑');
            if (own(p.patch,'slot')) {
              const n = slot(p.patch.slot); need(!h.locked && (n === c.slot || !week.cells[n]), '不能移动已锁位的格或覆盖目标');
              week.cells[c.slot] = null; c.slot = n; week.cells[n] = c;
            }
            const changed = Object.keys(p.patch).filter(k => k !== 'slot'); checkFields(p.patch,changed);
            for (const k of changed) item[k] = c[k] = p.patch[k];
          } else if (e.type === 'CELL_REMOVED') {
            shape(p,['cellId','action']); need(c.status === 'planned' && !h.locked, '已推进格不可删除');
            need(['return_to_pool','drop'].includes(p.action), '未知移除方式');
            week.cells[c.slot] = null; item.status = p.action === 'drop' ? 'archived' : 'pooled';
          } else if (e.type === 'CELL_IGNITED' || e.type === 'CELL_DONE') {
            const done = e.type === 'CELL_DONE'; shape(p,done ? ['cellId','directDone'] : ['cellId']);
            need(done ? c.status !== 'done' && p.directDone === (c.status === 'planned') : c.status === 'planned', '非法推进或 directDone 不符');
            h.locked = true;
            h.stack.push({ seq: e.seq, day: e.day, from: c.status, hasLine: c.satisficingLine !== null });
            if (c.status === 'planned') c.ignitedDay = e.day;
            c.status = done ? 'done' : 'ignited';
            if (done) { c.completedDay = e.day; item.status = 'done'; }
            recordProgress(ctx,week,ctx.records.get(key),c,done);
          } else if (e.type === 'CELL_UNDONE') {
            shape(p,['cellId','undoSeq']); const lastStep = h.stack.pop();
            need(lastStep && lastStep.seq === p.undoSeq && lastStep.day === e.day, '只能撤回本逻辑日的最近有效跃迁');
            c.status = lastStep.from; c.completedDay = null; item.status = 'placed';
            if (c.status === 'planned') c.ignitedDay = null;
            week.hitLines = computeHitLines(week.cells);
          } else need(false, '未知事件类型');
        }
      }
    }
    s.trace.push(clone(e));
  }
  function patchFields(target, patch, allowed) {
    shape(patch,[],allowed); const keys = Object.keys(patch); need(keys.length,'空编辑'); checkFields(patch,keys); Object.assign(target,patch);
  }
  function replay(raw) {
    shape(raw,['schemaVersion','kitId','pool','weeks','trace']);
    need(raw.schemaVersion === 1 && raw.kitId === KIT_ID && Array.isArray(raw.trace), '套件、版本或 trace 不符');
    const ctx = context();
    let due = null;
    for (const e of raw.trace) {
      if (due) need(e.type === 'WEEK_SETTLED' && e.weekKey === due.weekKey && e.day === due.day, '最终去向与结算不可拆分');
      apply(ctx,e);
      due = e.type === 'ROLLOVER_CHOSEN' && !pending(ctx,ctx.state.weeks[e.weekKey]).length ? e : null;
    }
    need(!due, '最终去向缺少同日结算证据');
    need(same(raw.pool,ctx.state.pool) && same(raw.weeks,ctx.state.weeks), '快照与事件回放不符');
    return ctx;
  }
  const validateState = raw => replay(raw).state;
  function emit(ctx,day,key,type,payload) { apply(ctx,{ seq: ctx.state.trace.length + 1, day, weekKey: key, type, payload }); }
  function open(ctx,day,key) {
    need(key === getIsoWeekInfo(day).weekKey,'不得在非当前周落位');
    if (!own(ctx.state.weeks,key)) emit(ctx,day,key,'WEEK_OPENED',{});
  }
  function capture(ctx,input,day) {
    shape(input,['title','flavor'],['itemId','firstStep','satisficingLine','seriesTag']);
    let id = input.itemId;
    if (!own(input,'itemId')) { let n = ctx.state.trace.length + 1; do { id = 'p' + n++; } while (ctx.items.has(id)); }
    emit(ctx,day,null,'POOL_ADDED',{ firstStep: null, satisficingLine: null, seriesTag: null, ...input, itemId: id, capturedDay: day });
    return id;
  }
  function addPoolItem(state,input,day) { const ctx = replay(state); capture(ctx,input,day); return ctx.state; }
  function eventCommand(state,key,type,p,day) { const ctx = replay(state); emit(ctx,day,key,type,p); return ctx.state; }
  const editPoolItem = (s,itemId,patch,d) => eventCommand(s,null,'POOL_EDITED',{itemId,patch},d);
  const archivePoolItem = (s,itemId,d) => eventCommand(s,null,'POOL_ARCHIVED',{itemId},d);
  function placeCell(state,key,n,source,day) {
    const ctx = replay(state);
    const itemId = typeof source === 'string' ? source : capture(ctx,source,day);
    open(ctx,day,key); emit(ctx,day,key,'CELL_PLACED',{slot: n,itemId}); return ctx.state;
  }
  function editCell(s,key,cellId,patch,d) {
    const ctx = replay(s); const half = locate(ctx.state.weeks[key],cellId).status === 'ignited';
    emit(ctx,d,key,half ? 'LINE_SET' : 'CELL_EDITED',{cellId,patch}); return ctx.state;
  }
  const removePlannedCell = (s,key,cellId,action,d) => eventCommand(s,key,'CELL_REMOVED',{cellId,action},d);
  const igniteCell = (s,key,cellId,d) => eventCommand(s,key,'CELL_IGNITED',{cellId},d);
  function completeCell(s,key,cellId,d) {
    const ctx = replay(s), directDone = locate(ctx.state.weeks[key],cellId).status === 'planned';
    emit(ctx,d,key,'CELL_DONE',{cellId,directDone}); return ctx.state;
  }
  function undoCellToday(s,key,cellId,d) {
    const ctx = replay(s), stack = ctx.history.get(locate(ctx.state.weeks[key],cellId).cellId).stack;
    emit(ctx,d,key,'CELL_UNDONE',{cellId,undoSeq: stack[stack.length-1]?.seq}); return ctx.state;
  }
  function getNudgeCells(week,day) {
    parseBusinessDay(day); return clone(week.cells.filter(c => c?.status === 'ignited' && diffBusinessDays(day,c.ignitedDay) >= 3));
  }
  function getUnsettledPastWeeks(state,day) {
    const ctx = replay(state), key = getIsoWeekInfo(day).weekKey;
    return Object.entries(ctx.state.weeks).filter(([k,w]) => k < key && !w.settledDay).map(([weekKey,w]) => ({weekKey, pendingCellIds: pending(ctx,w).map(c => c.cellId)}));
  }
  function resolveCarryoverItem(state,key,cellId,action,options,day) {
    const ctx = replay(state), current = getIsoWeekInfo(day).weekKey;
    shape(options,action === 'carry_to_current' ? ['slot'] : []);
    if (action === 'carry_to_current') open(ctx,day,current);
    emit(ctx,day,key,'ROLLOVER_CHOSEN',{cellId,action,...options});
    if (!pending(ctx,ctx.state.weeks[key]).length) emit(ctx,day,key,'WEEK_SETTLED',{});
    return ctx.state;
  }
  function settleWeekIfReady(state,key,day) {
    const ctx = replay(state), w = ctx.state.weeks[key]; need(w && key < getIsoWeekInfo(day).weekKey,'仅允许结算旧周');
    if (!w.settledDay && !pending(ctx,w).length) emit(ctx,day,key,'WEEK_SETTLED',{});
    return ctx.state;
  }
  function peekMetrics(raw) { return raw == null ? zero() : replay(raw).metrics; }
  function counts() { return { N_planned: 0, N_ignited: 0, N_done: 0, withLine: [0,0], withoutLine: [0,0], explicit: [0,0] }; }
  function tally(t,c,history) {
    t.N_planned++;
    if (c.status === 'planned') return;
    t.N_ignited++; const done = Number(c.status === 'done'); t.N_done += done;
    const entry = history.stack[0];
    const group = entry.hasLine ? t.withLine : t.withoutLine;
    group[0] += done; group[1]++;
    if (!done || history.stack.length === 2) { t.explicit[0] += done; t.explicit[1]++; }
  }
  function rates(t,cold) {
    const ratio = (n,d) => !cold && d ? n/d : null;
    const withLine = ratio(...t.withLine), without = ratio(...t.withoutLine);
    const phase0 = t.N_planned - t.N_ignited, phase1 = t.N_ignited - t.N_done, unfinished = phase0 + phase1;
    return { ...t, P_ignite: ratio(t.N_ignited,t.N_planned), P_close: ratio(t.N_done,t.N_ignited),
      P_close_with_line: withLine, P_close_without_line: without, satisficingLift: withLine === null || without === null ? null : withLine - without,
      explicitCloseRate: ratio(...t.explicit), phase0, phase1, phase0Share: ratio(phase0,unfinished), phase1Share: ratio(phase1,unfinished) };
  }
  function computeStats(state,day) {
    parseBusinessDay(day); const ctx = replay(state), total = counts(), months = new Map();
    const groups = Object.fromEntries(flavors.map(f => [f,counts()]));
    for (const [key,w] of Object.entries(ctx.state.weeks)) {
      if (!w.settledDay || w.settledDay > day) continue;
      const month = w.startDay.slice(0,7);
      if (!months.has(month)) months.set(month,{ weeks: [], totalBingoLines: 0, totalNaggingDays: 0, series: new Map() });
      const m = months.get(month); m.weeks.push(key); m.totalBingoLines += w.hitLines.length;
      for (const c of w.cells) if (c) {
        tally(total,c,ctx.history.get(c.cellId)); tally(groups[c.flavor],c,ctx.history.get(c.cellId));
        if (c.status === 'done') {
          m.totalNaggingDays += c.naggingDays;
          if (c.seriesTag !== null) m.series.set(c.seriesTag,(m.series.get(c.seriesTag) || 0) + 1);
        }
      }
    }
    const coldStart = total.N_planned < 5;
    return { settledCellCount: total.N_planned, coldStart, message: coldStart ? '样本积累中' : null, ...rates(total,coldStart),
      byFlavor: Object.fromEntries(flavors.map(f => [f,rates(groups[f],coldStart)])),
      months: Object.fromEntries([...months].map(([k,{series,...m}]) => [k,{...m,bySeriesTag: Object.fromEntries(series)}])) };
  }
  window.CvpWeeklyBingo = Object.freeze({ KIT_ID, BINGO_LINES, parseBusinessDay, diffBusinessDays, getIsoWeekInfo,
    createInitialState, validateState, computeHitLines, addPoolItem, editPoolItem, archivePoolItem, placeCell, editCell,
    removePlannedCell, igniteCell, completeCell, undoCellToday, getNudgeCells, getUnsettledPastWeeks,
    resolveCarryoverItem, settleWeekIfReady, computeStats, peekMetrics });
}());
