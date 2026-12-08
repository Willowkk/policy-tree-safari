/* Weekly Bingo presentation. Only the adapter can commit a domain command. */
(function () {
  'use strict';
  const B = window.CvpWeeklyBingo, esc = window.CvpText.escape;
  const flavors = { chore: '动手琐事', decision: '消费决策', deep: '硬核成长' };
  const labels = { planned: '待破冰', ignited: '已破冰', done: '搞定' };
  const hints = {
    chore: ['先清空一个台面', '收好哪块就停？'],
    decision: ['先量肩宽或写下预算', '满足哪几条就下单？'],
    deep: ['先打开一次调度的入口函数', '能解释或验证什么就停？'],
  };
  const button = (action, label, attrs = '') => `<button type="button" data-wb="${action}" ${attrs}>${label}</button>`;
  const input = (name, label, value, extra = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
  const card = (title, body) => `<section class="wb-card"><h2>${title}</h2>${body}</section>`;
  // Guardrails stay folded until asked for: one title box, three capsules, one button.
  const caps = [['firstStep', '+ 5 分钟破冰步'], ['satisficingLine', '+ 80 分够用线'], ['seriesTag', '+ 主线标签']];
  const capNames = { firstStep: '5 分钟破冰步', satisficingLine: '80 分够用线', seriesTag: '主线标签' };
  const has = value => typeof value === 'string' && !!value.trim();
  const unfold = (name, value, hint, label) => `<div class="wb-extra" data-extra="${name}"${has(value) ? '' : ' hidden'}>` +
    `<label><span class="screen-reader">${label}</span><input name="${name}" value="${esc(value)}" placeholder="${esc(hint)}" autocomplete="off"></label></div>`;
  function fields(item) {
    const [first, line] = hints[item?.flavor || 'chore'];
    const value = { firstStep: item?.firstStep, satisficingLine: item?.satisficingLine, seriesTag: item?.seriesTag };
    const hint = { firstStep: first, satisficingLine: line, seriesTag: '例如 CS336、vLLM' };
    return `<label class="wb-title"><span class="screen-reader">事项标题</span><input name="title" value="${esc(item?.title)}" placeholder="这周想搞定什么？如买冬装、收拾卫生" required autocomplete="off"></label>` +
      `<div class="wb-flavors" role="radiogroup" aria-label="风味">${Object.entries(flavors).map(([id, name]) =>
        `<label><input type="radio" name="flavor" value="${id}"${(item?.flavor || 'chore') === id ? ' checked' : ''}><span>${name}</span></label>`).join('')}</div>` +
      `<div class="wb-caps">${caps.map(([name, label]) =>
        button('cap', label, `data-field="${name}" data-filled="${has(value[name])}" aria-expanded="${has(value[name])}"`)).join('')}</div>` +
      caps.map(([name]) => unfold(name, value[name], hint[name], capNames[name])).join('');
  }
  const disabled = value => value ? 'disabled' : '';
  const pct = value => value === null ? '—' : new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 }).format(value);

  function grid(week, nudges = new Set(), interactive = false, writable = false) {
    const cells = week?.cells || Array(9).fill(null);
    const lines = week?.hitLines || [];
    const center = slot => [50 + 100 * (slot % 3), 50 + 100 * Math.floor(slot / 3)];
    const ids = ['R0', 'R1', 'R2', 'C0', 'C1', 'C2', 'D0', 'D1'];
    const paths = B.BINGO_LINES.map(([start, , end], i) => {
      const [x1,y1] = center(start), [x2,y2] = center(end);
      return lines.includes(ids[i]) ? `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>` : '';
    }).join('');
    return `<div class="wb-grid" aria-label="九宫格棋盘">${cells.map((cell, n) => {
      const state = cell?.status || 'empty';
      const body = `<small>${n + 1} · ${cell ? labels[state] : '空位'}</small><strong>${cell ? esc(cell.title) : '＋'}</strong>${nudges.has(cell?.cellId) ? '<small class="wb-nudge">临门一脚</small>' : ''}`;
      return interactive && (cell || writable)
        ? button('slot', body, `class="wb-cell ${state}" data-slot="${n}"`)
        : `<div class="wb-cell ${state}" ${cell ? `title="${esc(cell.title)}"` : ''}>${body}</div>`;
    }).join('')}${paths ? `<svg class="wb-lines" viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>` : ''}</div>`;
  }

  function create(container, { change }) {
    const root = document.createElement('div');
    root.className = 'wb-kit';
    root.innerHTML = `<main class="app wb-main"><header class="wb-heading"><small>周度破冰板</small><h1 tabindex="-1"></h1></header>
      <p class="wb-note" data-wb-notice role="status" hidden></p><div data-wb-page></div></main>
      <nav class="bottom-nav" aria-label="周度破冰板导航"><a class="hub-link" href="#/" aria-label="返回 CVP Kits 启动台">[← HUB]</a>
      ${[['board','本周棋盘'],['pool','念叨池'],['stats','统计墙']].map(([id,label]) => button('tab',label,`data-tab="${id}"`)).join('')}</nav>
      <dialog class="wb-dialog" aria-labelledby="wb-dialog-title"><div class="sheet"><header class="sheet-header"><h2 id="wb-dialog-title" tabindex="-1" autofocus></h2>${button('close','×','class="close-sheet" aria-label="关闭"')}</header><div data-wb-dialog></div><p role="alert" class="wb-error" data-wb-error></p></div></dialog>`;
    container.append(root);
    const page = root.querySelector('[data-wb-page]'), notice = root.querySelector('[data-wb-notice]');
    const dialog = root.querySelector('dialog'), body = dialog.querySelector('[data-wb-dialog]'), errorBox = dialog.querySelector('[data-wb-error]');
    let model = null, tab = 'board', command = null, opened = null, lastFocus = null;
    const key = () => B.getIsoWeekInfo(model.day).weekKey;
    const week = () => model.state.weeks[key()];
    const available = () => Array.from({ length: 9 }, (_, n) => n).filter(n => !week()?.cells[n]);
    const canWrite = () => model.canWrite && !model.error;
    const action = (label, fn, extra = '') => button('run', label, `data-action="${fn}" ${extra}`);
    let commands = [];
    function runButton(label, fn, extra = '') { return action(label, commands.push(fn) - 1, extra); }
    function show(title, markup, submit = null) {
      if (!dialog.open) {
        const trigger = document.activeElement?.dataset;
        lastFocus = trigger?.action !== undefined ? `[data-action="${trigger.action}"]` :
          trigger?.slot !== undefined ? `[data-slot="${trigger.slot}"]` : null;
      }
      opened = model;
      command = submit;
      dialog.querySelector('h2').textContent = title;
      body.innerHTML = markup;
      errorBox.textContent = '';
      const select = body.querySelector('[name="flavor"]:checked');
      if (select) updateHints(select);
      if (!dialog.open) dialog.showModal();
    }
    const form = (markup, label = '保存') => `<form>${markup}<footer class="wb-actions">${button('close','取消','class="text"')}<button class="primary" type="submit">${label}</button></footer></form>`;
    function updateHints(select) {
      const [first, line] = hints[select.value];
      body.querySelector('[name="firstStep"]').placeholder = first;
      body.querySelector('[name="satisficingLine"]').placeholder = line;
    }
    // Capsules fold an optional field in place. The input stays in the form even
    // while hidden, so an already-typed value survives a fold and still submits.
    function fold(control, open) {
      const box = body.querySelector(`[data-extra="${control.dataset.field}"]`);
      if (!box) return;
      control.setAttribute('aria-expanded', String(open));
      box.hidden = !open;
      const input = box.querySelector('input');
      if (open) input.focus();
      else control.dataset.filled = String(!!input.value.trim());
    }
    function write(fn) {
      try {
        if (!canWrite()) throw new Error('当前窗口只读，本次操作未保存。');
        if (opened.day !== model.day) throw new Error('逻辑日已变化，请保留输入，关闭后按新棋盘重新操作。');
        const current = opened;
        update(change(current.state, (s, day) => {
          if (day !== current.day) throw new Error('逻辑日已变化，请按新棋盘重新操作。');
          return fn(s, day);
        }));
        dialog.close();
        render();
      } catch (error) { errorBox.textContent = error.message; }
    }
    function pickSlot(title, fn) {
      const slots = available();
      if (!slots.length) { show(title, '<p class="wb-note">本周 9 格已满。可以先留在念叨池，或换一个处理方式。</p>'); return; }
      show(title, form(`<label>本周空位<select name="slot">${slots.map(n => `<option value="${n}">第 ${n + 1} 格</option>`).join('')}</select></label>`, '放到棋盘'), values => fn(Number(values.slot)));
    }
    function chooseCell(slot) {
      const k = key(), c = week()?.cells[slot];
      if (!c) {
        if (!canWrite()) return;
        const list = model.state.pool.filter(i => i.status === 'pooled');
        show(`第 ${slot + 1} 格 · 新建事项`, form(fields()) + (list.length ? `<details><summary>也可从念叨池选</summary><div class="wb-actions wb-pick">${list.map(i => runButton(esc(i.title), () => write((s,d) => B.placeCell(s,k,slot,i.itemId,d)), 'class="wb-soft"')).join('')}</div></details>` : ''), values => write((s,d) => B.placeCell(s,k,slot,values,d)));
        return;
      }
      const id = c.cellId, half = c.status === 'ignited', planned = c.status === 'planned';
      const line = `<div class="wb-line"><small>80 分满意线</small><p>${esc(c.satisficingLine || '做到什么程度就算够用？')}</p></div>`;
      if (!canWrite()) { show(c.title, `<p class="wb-note">${labels[c.status]} · 念叨了 ${c.naggingDays} 天</p>${line}`); return; }
      const locked = model.state.trace.some(e => e.weekKey === k && e.payload.cellId === id && (e.type === 'CELL_DONE' || e.type === 'CELL_IGNITED'));
      const tryUndo = () => { try { B.undoCellToday(model.state,k,id,model.day); return true; } catch (_) { return false; } };
      const commandFor = method => () => write((s,d) => B[method](s,k,id,d));
      const remove = which => () => write((s,d) => B.removePlannedCell(s,k,id,which,d));
      let editing = '';
      if (planned) {
        const move = locked ? '' : `<label>位置<select name="slot"><option value="${slot}">第 ${slot + 1} 格（当前）</option>${available().map(n => `<option value="${n}">第 ${n + 1} 格</option>`).join('')}</select></label>`;
        editing = `<details><summary>编辑事项</summary>${form(fields(c) + move)}</details>`;
      } else if (half) {
        editing = form(input('satisficingLine','补写或更新满意线',c.satisficingLine,'placeholder="做到什么程度就算够用？"'),'保存满意线');
      }
      show(c.title, `<p class="wb-note">${labels[c.status]} · ${flavors[c.flavor]} · 念叨了 ${c.naggingDays} 天</p>${c.firstStep ? `<p class="wb-step">破冰步：${esc(c.firstStep)}</p>` : ''}${line}
        <div class="wb-actions">${planned ? runButton('已破冰',commandFor('igniteCell'),'class="primary"') : ''}${c.status !== 'done' ? runButton(planned ? '已搞定' : '达线搞定',commandFor('completeCell'),`class="${planned ? 'wb-soft' : 'primary'}"`) : ''}${tryUndo() ? runButton('当日撤回',commandFor('undoCellToday'),'class="wb-soft"') : ''}</div>${editing}
        ${planned && !locked ? `<div class="wb-actions">${runButton('退回念叨池',remove('return_to_pool'),'class="text"')}${runButton('移除格子',remove('drop'),'class="text"')}</div>` : ''}`,
        values => write((s,d) => B.editCell(s,k,id,planned ? values : { satisficingLine: values.satisficingLine },d)));
    }
    function editPool(item) {
      show(item ? '编辑念叨' : '记一件念叨', form(fields(item)), values => write((s,d) => item ? B.editPoolItem(s,item.itemId,values,d) : B.addPoolItem(s,values,d)));
    }
    function oldChoice(weekKey,id) {
      const c = model.state.weeks[weekKey].cells.find(c => c?.cellId === id);
      const resolve = (kind, opts = {}) => write((s,d) => B.resolveCarryoverItem(s,weekKey,id,kind,opts,d));
      show(c.title, `<p class="wb-note">${weekKey} 已冻结。选个去向就好，不扣分。</p><div class="wb-actions">${runButton('带入本周空格',() => pickSlot('带入本周空格',slot => resolve('carry_to_current',{slot})),'class="primary"')}${runButton('放回念叨池',() => resolve('return_to_pool'),'class="wb-soft"')}${runButton('体面放弃',() => resolve('drop'),'class="wb-soft"')}</div>`);
    }
    function board() {
      const w = week(), pending = B.getUnsettledPastWeeks(model.state,model.day);
      const nudges = new Set(w ? B.getNudgeCells(w,model.day).map(c => c.cellId) : []);
      const done = w?.cells.filter(c => c?.status === 'done').length || 0;
      const iso = B.getIsoWeekInfo(model.day);
      return `<div class="wb-board-head"><span>${iso.startDay} — ${iso.endDay}</span><strong>${done}/9 格 · ${w?.hitLines.length || 0}/8 线</strong></div>${grid(w,nudges,true,canWrite())}
        ${!w ? '<p class="wb-note">不必填满再开局。生活小事和硬核目标都能占一格。</p>' : ''}${pending.map(({weekKey,pendingCellIds}) => {
          const old = model.state.weeks[weekKey];
          return card(`${weekKey} · 冻结待结算`, `<p class="wb-note">旧盘不再改动；没做完的事不会自动挤进新周。</p><details><summary>查看旧棋盘</summary>${grid(old)}</details>
            ${pendingCellIds.length ? old.cells.filter(c => pendingCellIds.includes(c?.cellId)).map(c => `<div class="wb-row"><span>${esc(c.title)}</span>${runButton('选去向',() => oldChoice(weekKey,c.cellId),`class="wb-soft" ${disabled(!canWrite())}`)}</div>`).join('') : '<p class="wb-note">没有遗留格，等待可写窗口完成结算。</p>'}`);
        }).join('')}`;
    }
    function pool() {
      const items = model.state.pool.filter(i => i.status === 'pooled');
      return `<div class="wb-actions">${runButton('＋ 记一件念叨',() => editPool(null),`class="primary" ${disabled(!canWrite())}`)}</div>${!items.length ? '<p class="wb-note">暂时没有念叨。想到什么，下次顺手记进来。</p>' : ''}${items.map(i => card(esc(i.title),
        `<p class="wb-note">${flavors[i.flavor]} · 念叨了 ${Math.max(0,B.diffBusinessDays(model.day,i.capturedDay))} 天</p>
        <div class="wb-actions">${runButton('放到本周',() => pickSlot('放到本周',slot => write((s,d) => B.placeCell(s,key(),slot,i.itemId,d))),`class="wb-soft" ${disabled(!canWrite())}`)}${runButton('编辑',() => editPool(i),`class="text" ${disabled(!canWrite())}`)}${runButton('删除',() => show('删除这件念叨？',`<p>${esc(i.title)}</p><div class="wb-actions">${runButton('确认删除',() => write((s,d) => B.archivePoolItem(s,i.itemId,d)),'class="wb-soft"')}</div>`),`class="text" ${disabled(!canWrite())}`)}</div>`)).join('')}`;
    }
    function stats() {
      const s = B.computeStats(model.state,model.day), m = B.peekMetrics(model.state);
      const lift = s.satisficingLift === null ? '—' : `${new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1,signDisplay:'exceptZero'}).format(s.satisficingLift * 100)} 个百分点`;
      const cohort = c => `${c[0]}/${c[1]}`;
      return card('破冰转化',`<p class="wb-note">只统计已结算的 ${s.settledCellCount} 格；本周不进分母。</p>${s.coldStart ? '<p class="wb-line">样本积累中 · 满 5 格后显示比例</p>' : ''}<dl class="wb-metrics"><div><dt>开始破冰 · ${s.N_ignited}/${s.N_planned}</dt><dd>${pct(s.P_ignite)}</dd></div><div><dt>破冰后收尾 · ${s.N_done}/${s.N_ignited}</dt><dd>${pct(s.P_close)}</dd></div></dl><p class="wb-note">显式破冰（不含直接搞定）：${cohort(s.explicit)} 格收尾 · ${pct(s.explicitCloseRate)}</p>`) +
        card('西蒙满意线 · 实证增益',`<p class="wb-note">以破冰当时有没有写满意线分组，不推断因果。</p><dl class="wb-metrics"><div><dt>已写 · ${cohort(s.withLine)}</dt><dd>${pct(s.P_close_with_line)}</dd></div><div><dt>未写 · ${cohort(s.withoutLine)}</dt><dd>${pct(s.P_close_without_line)}</dd></div></dl><p>组间差：${lift}</p>`) +
        card('分风味与卡点',Object.entries(s.byFlavor).map(([f,r]) => `<div class="wb-stat-row"><strong>${flavors[f]} · ${r.N_planned} 格</strong><p>破冰 ${pct(r.P_ignite)} · 收尾 ${pct(r.P_close)}</p><p>未破冰 ${r.phase0} · 开头未收尾 ${r.phase1}</p></div>`).join('')) +
        card('连线成就',`<p>历次首达 ${m.totalBingoLines} 线 · 单周最高 ${m.bestWeekBingoLines} 线 · 满盘 ${m.fullBoardWeeks} 周</p>`) +
        card('月度战利品棋盘墙',Object.entries(s.months).reverse().map(([month,r]) => `<details><summary>${month} · ${r.totalBingoLines} 线 · 清掉 ${r.totalNaggingDays} 念叨天</summary>
          ${Object.entries(r.bySeriesTag).map(([tag,n]) => `<p class="wb-note">${esc(tag)} · 推进 ${n} 次</p>`).join('')}${r.weeks.map(k => `<div class="wb-archive"><p class="wb-note">${k}</p>${grid(model.state.weeks[k])}</div>`).join('')}</details>`).join('') || '<p class="wb-note">结算第一周后，月度棋盘会在这里出现。</p>');
    }
    function render() {
      notice.textContent = model.error || (canWrite() ? '' : '当前窗口只读。可查看原记录；回到持有写入权的窗口再修改。');
      notice.hidden = !notice.textContent;
      // Leave an open form and its event indices alone across timer/lock refreshes.
      if (dialog.open) return;
      commands = [];
      root.querySelector('h1').textContent = {board:'本周棋盘',pool:'念叨池',stats:'统计墙'}[tab];
      root.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
      page.innerHTML = ({ board, pool, stats })[tab]();
    }
    function update(next) {
      const previous = model;
      model = next;
      if (!previous || previous.day !== next.day || previous.canWrite !== next.canWrite || previous.error !== next.error || JSON.stringify(previous.state) !== JSON.stringify(next.state)) render();
    }
    root.addEventListener('click', e => {
      const control = e.target.closest('[data-wb]');
      if (!control || control.disabled) return;
      switch (control.dataset.wb) {
        case 'tab': tab = control.dataset.tab; render(); root.querySelector('h1').focus(); window.scrollTo(0,0); break;
        case 'slot': chooseCell(Number(control.dataset.slot)); break;
        case 'run': commands[Number(control.dataset.action)]?.(); break;
        case 'cap': fold(control, control.getAttribute('aria-expanded') !== 'true'); break;
        case 'close': dialog.close(); break;
      }
    });
    dialog.addEventListener('close', () => {
      if (dialog.open || !root.isConnected) return;
      render();
      (lastFocus && page.querySelector(lastFocus) || root.querySelector('h1')).focus({ preventScroll: true });
    });
    dialog.addEventListener('change', e => { if (e.target.name === 'flavor') updateHints(e.target); });
    // Clearing an unfolded field folds it back, but only once the user leaves it —
    // collapsing mid-keystroke would eat the retype.
    dialog.addEventListener('focusout', e => {
      const box = e.target?.closest?.('[data-extra]');
      if (!box || String(e.target.value || '').trim()) return;
      // Moving to the submit button must not reflow the form under the finger.
      if (e.relatedTarget?.closest?.('footer')) return;
      const cap = body.querySelector(`[data-wb="cap"][data-field="${box.dataset.extra}"]`);
      if (cap) fold(cap, false);
    });
    dialog.addEventListener('input', e => {
      const box = e.target?.closest?.('[data-extra]');
      if (!box) return;
      const cap = body.querySelector(`[data-wb="cap"][data-field="${box.dataset.extra}"]`);
      if (cap) cap.dataset.filled = String(!!String(e.target.value || '').trim());
    });
    dialog.addEventListener('submit', e => {
      e.preventDefault();
      const values = Object.fromEntries([...new FormData(e.target)].map(([key,value]) => [key,key === 'slot' ? Number(value) : value.trim() || null]));
      command?.(values);
    });
    return { update, remove() { if (dialog.open) dialog.close(); root.remove(); } };
  }
  window.PreviewWeeklyBingo = Object.freeze({ create });
}());
