/* Independent local preview. Manual records only; no timers or reservation sessions. */
(function () {
  'use strict';
  const copy = window.CvpValues.clone;
  const escape = window.CvpText.escape;
  const identifier = () => window.CvpIds.create('seat');
  const chainNames = { main: '主链', aux: '预约链' };
  const recordNames = { completed: '完成', reservation_success: '预约成功', allowed: '允许判例', failed: '违规', edited: '修改规则', reserved: '历史预约', started: '历史开始' };
  let root = null, notify = () => {}, clock = () => new Date().toISOString(), persist = () => true;
  let seats = [], selected = null, newDraft = null;
  const drafts = new Map();
  let boundRoot = null;

  // The backup module supplies the same complete validation used for import and
  // storage. The local fallback keeps this script safe when opened on its own.
  function validate(value) {
    if (window.PreviewBackup && typeof window.PreviewBackup.validateSeats === 'function') return window.PreviewBackup.validateSeats(value);
    if (!Array.isArray(value) || value.length > 100) throw new Error('座位数据无效或数量超限。');
    const result = copy(value), ids = new Set();
    const string = (text, max, empty = false) => typeof text === 'string' && text.length <= max && (empty || !!text.trim());
    const number = (value, min = 0) => Number.isSafeInteger(value) && value >= min && value <= 1000000;
    const types = new Set(Object.keys(recordNames));
    for (const seat of result) {
      if (!seat || typeof seat !== 'object' || !string(seat.id, 512) || ids.has(seat.id) || !string(seat.name, 100) || !string(seat.rule, 20000) || !string(seat.task ?? '', 20000, true)) throw new Error('座位名称、规则或 ID 无效。');
      ids.add(seat.id); seat.task ??= '';
      if (!Array.isArray(seat.cases) || seat.cases.length > 2000 || !Array.isArray(seat.records) || seat.records.length > 10000) throw new Error('座位判例或历史格式无效。');
      for (const chain of ['main', 'aux']) if (!seat[chain] || !number(seat[chain].count) || !number(seat[chain].generation, 1)) throw new Error('座位链次数或代次无效。');
      for (const [kind, records] of [['case', seat.cases], ['record', seat.records]]) {
        const seen = new Set();
        for (const record of records) {
          if (!record || !string(record.id, 512) || seen.has(record.id) || !string(record.at, 64) || !Number.isFinite(Date.parse(record.at)) || !['main', 'aux'].includes(record.chain) || !number(record.generation, 1) || record.generation > seat[record.chain].generation) throw new Error('座位记录的 ID、时间或所属链无效。');
          seen.add(record.id);
          if (kind === 'case' && !string(record.condition, 20000)) throw new Error('判例条件无效。');
          if (kind === 'record' && (!types.has(record.type) || !string(record.task ?? '', 20000, true) || !string(record.note ?? '', 20000, true) || (record.before !== undefined && !string(record.before, 40200, true)) || (record.after !== undefined && !string(record.after, 40200, true)) || (record.oldCount !== undefined && !number(record.oldCount)))) throw new Error('座位历史内容无效。');
        }
      }
    }
    return result;
  }
  // Local storage is synchronous. A failed write must leave counters, records,
  // input drafts and the pending review exactly as they were before the action.
  function commit(mutate) {
    const previous = copy(seats);
    try {
      mutate();
      seats = validate(seats);
      const result = persist(copy(seats), copy(previous));
      if (result === false) throw new Error('本机保存失败，这次操作尚未保存。请重试或导出已有记录。');
      if (result && typeof result.then === 'function') throw new Error('座位保存回调必须同步完成。');
      return true;
    } catch (error) {
      seats = previous;
      notify(error && error.message ? error.message : '本机保存失败，这次操作尚未保存。');
      render();
      return false;
    }
  }

  function seedSeat(id, name, rule, main, aux, anchorDay) {
    const records = [];
    for (const chain of ['main', 'aux']) {
      const count = chain === 'main' ? main : aux;
      for (let index = count; index >= 1; index--) {
        const at = new Date(anchorDay + 'T12:00:00.000Z'); at.setUTCDate(at.getUTCDate() - count + index - 1);
        records.push({ id: id + '-example-' + chain + '-' + index, at: at.toISOString().slice(0, 10) + 'T09:00:00+08:00', type: chain === 'main' ? 'completed' : 'reservation_success', chain, generation: 1, task: '', note: chainNames[chain] + ' ' + index });
      }
    }
    return { id, name, rule, task: '', main: { count: main, generation: 1 }, aux: { count: aux, generation: 1 }, cases: [], records };
  }
  function defaultSeats(now) {
    if (!Number.isFinite(Date.parse(now))) throw new Error('预览时间无效，无法生成示例座位。');
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
    const anchorDay = ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
    return [
      seedSeat('seat-desk', '书桌', '坐到书桌前，只做预先决定的工作。', 12, 2, anchorDay),
      seedSeat('seat-reading', '阅读角', '坐到阅读角后，只阅读纸质书。', 4, 0, anchorDay),
      seedSeat('seat-yoga', '瑜伽垫', '铺开瑜伽垫后，只练习瑜伽。', 0, 0, anchorDay),
    ];
  }
  function blankDraft(seat) {
    return { chain: 'main', panel: null, task: '', condition: '', caseId: '', name: seat.name, rule: seat.rule, beforeName: seat.name, beforeRule: seat.rule, confirmation: null };
  }
  function getDraft(seat) {
    if (!drafts.has(seat.id)) drafts.set(seat.id, blankDraft(seat));
    return drafts.get(seat.id);
  }
  function currentCases(seat, chain) { return seat.cases.filter(item => item.chain === chain && item.generation === seat[chain].generation); }
  function matchedCase(seat, draft) { return currentCases(seat, draft.chain).find(item => item.condition.trim() === draft.condition.trim()); }
  function clearConfirmations() { drafts.forEach(draft => { draft.confirmation = null; }); }
  function date(value) {
    try { return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)); }
    catch (_) { return String(value); }
  }
  function timestamp() {
    const at = String(clock());
    if (!Number.isFinite(Date.parse(at))) throw new Error('记录时间无效，这次操作尚未保存。');
    return at;
  }
  function addRecord(seat, chain, type, fields = {}) {
    seat.records.unshift({ id: identifier(), at: timestamp(), type, chain, generation: seat[chain].generation, task: '', note: '', ...fields });
  }
  function cancelDraft(seat) {
    const chain = getDraft(seat).chain;
    drafts.set(seat.id, { ...blankDraft(seat), chain });
  }
  function changes(record) {
    return `${record.before !== undefined ? `<div class="ps-version"><small>修改前</small><p>${escape(record.before)}</p></div>` : ''}${record.after !== undefined ? `<div class="ps-version"><small>修改后</small><p>${escape(record.after)}</p></div>` : ''}`;
  }
  function field(name, label, value, options = {}) {
    const key = 'ps-' + name;
    return `<label class="ps-label" for="${key}">${escape(label)}</label>${options.line ? `<input id="${key}" data-seat-input="${name}" value="${escape(value)}" maxlength="100" required>` : `<textarea id="${key}" data-seat-input="${name}" maxlength="20000" ${options.required ? 'required' : ''} ${options.placeholder ? `placeholder="${escape(options.placeholder)}"` : ''}>${escape(value)}</textarea>`}`;
  }
  function button(action, text, extra = '') { return `<button type="button" class="text" data-seat-action="${action}" ${extra}>${text}</button>`; }
  function panel(seat, draft) {
    if (draft.panel === 'complete') return `<form class="ps-form" data-seat-form="complete">${field('task', '内容（选填）', draft.task, { placeholder: '本次完成了什么' })}<div class="ps-actions"><button type="submit" class="primary">保存记录</button>${button('cancel', '取消')}</div></form>`;
    if (draft.panel === 'edit') return `<form class="ps-form" data-seat-form="edit">${field('name', '名称', draft.name, { line: true })}${field('rule', '规则', draft.rule, { required: true })}<div class="ps-actions"><button type="submit" class="primary">保存</button>${button('cancel', '取消')}</div></form>`;
    if (draft.panel !== 'issue') return `<div class="ps-actions"><button type="button" class="primary" data-seat-action="complete">记录完成</button>${button('issue', '记录情况')}</div>`;
    const cases = currentCases(seat, draft.chain), prior = matchedCase(seat, draft), confirm = draft.confirmation;
    return `<form class="ps-form" data-seat-form="issue">${cases.length ? `<label class="ps-label" for="ps-precedent">已有判例</label><select id="ps-precedent" data-seat-input="caseId"><option value="">选择判例（选填）</option>${cases.map(item => `<option value="${escape(item.id)}" ${draft.caseId === item.id ? 'selected' : ''}>${escape(item.condition)}</option>`).join('')}</select>` : ''}${field('condition', '情况', draft.condition, { required: true, placeholder: '发生了什么？适用条件是什么？' })}<div class="ps-actions"><button type="submit" class="primary" data-seat-allow ${!draft.condition.trim() ? 'disabled' : ''}>允许并记为判例</button><button type="button" class="text ps-danger" data-seat-action="fail-review" ${!draft.condition.trim() || prior ? 'disabled' : ''}>判定违规</button>${button('cancel', '取消')}</div><p class="ps-help" data-seat-protected ${prior ? '' : 'hidden'}>同一轮中这个情况已有允许判例。</p><div class="ps-confirmation" ${confirm ? '' : 'hidden'}>${confirm ? `<p>将清零${chainNames[confirm.chain]}的 ${confirm.count} 次成功记录，历史会保留。</p><div class="ps-actions"><button type="button" class="primary ps-danger-button" data-seat-action="fail-confirm">确认违规</button>${button('fail-cancel', '取消')}</div>` : ''}</div></form>`;
  }
  function detail(seat, draft) {
    return `<section class="quiet-card ps-detail" aria-label="${escape(seat.name)} 详情"><div class="ps-detail-head"><h2>${escape(seat.name)}</h2>${button('edit', '修改')}</div><p class="ps-rule">${escape(seat.rule)}</p><div class="ps-metric"><div class="segments" role="group" aria-label="记录对象">${['main', 'aux'].map(chain => `<button type="button" data-seat-action="chain" data-seat-chain="${chain}" aria-pressed="${draft.chain === chain}">${chainNames[chain]}</button>`).join('')}</div><div class="ps-value" aria-label="${chainNames[draft.chain]} ${seat[draft.chain].count}">${seat[draft.chain].count}</div></div>${panel(seat, draft)}</section><div class="ps-disclosures"><details class="ps-history"><summary>判例<span aria-hidden="true">›</span></summary>${seat.cases.length ? `<ul>${[...seat.cases].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map(item => `<li><time datetime="${escape(item.at)}">${date(item.at)}</time><small>${chainNames[item.chain]}${item.generation !== seat[item.chain].generation ? ' · 历史' : ''}</small><p>${escape(item.condition)}</p></li>`).join('')}</ul>` : '<p class="ps-empty">暂无判例</p>'}</details><details class="ps-history"><summary>记录<span aria-hidden="true">›</span></summary>${seat.records.length ? `<ul>${[...seat.records].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map(item => `<li><time datetime="${escape(item.at)}">${date(item.at)}</time><div>${recordNames[item.type] || escape(item.type)} · ${chainNames[item.chain]}</div>${item.task ? `<p>${escape(item.task)}</p>` : ''}${item.note ? `<p>${escape(item.note)}</p>` : ''}${changes(item)}</li>`).join('')}</ul>` : '<p class="ps-empty">暂无记录</p>'}</details></div>`;
  }
  function render() {
    if (!root) return;
    const seat = seats.find(item => item.id === selected);
    root.innerHTML = `<header class="page-heading"><h1>神圣座位</h1><button type="button" class="text" data-seat-action="add" aria-expanded="${!!newDraft}">新增</button></header><div class="seat-choices ps-choices" role="group" aria-label="选择神圣座位">${seats.map(item => `<button type="button" class="seat-choice" data-seat-action="select" data-seat-id="${escape(item.id)}" aria-expanded="${selected === item.id}" aria-pressed="${selected === item.id}" aria-label="${escape(item.name)} 主链成功 ${item.main.count} 次">${escape(item.name)}<span>${item.main.count}</span></button>`).join('')}</div>${newDraft ? `<form class="quiet-card ps-form ps-new" data-seat-form="new">${field('newName', '名称', newDraft.name, { line: true })}${field('newRule', '规则', newDraft.rule, { required: true })}<div class="ps-actions"><button type="submit" class="primary">新增</button>${button('cancel-new', '取消')}</div></form>` : ''}${!seats.length && !newDraft ? '<p class="ps-empty">还没有神圣座位</p>' : ''}${seat ? detail(seat, getDraft(seat)) : ''}`;
  }
  function updateIssueControls(seat, draft) {
    const form = root.querySelector('[data-seat-form="issue"]');
    if (!form) return;
    const prior = matchedCase(seat, draft), allowed = form.querySelector('[data-seat-allow]'), fail = form.querySelector('[data-seat-action="fail-review"]'), protectedText = form.querySelector('[data-seat-protected]'), select = form.querySelector('select');
    if (allowed) allowed.disabled = !draft.condition.trim();
    if (fail) fail.disabled = !draft.condition.trim() || !!prior;
    if (protectedText) protectedText.hidden = !prior;
    if (select) select.value = draft.caseId;
    const confirmation = form.querySelector('.ps-confirmation');
    if (confirmation && !draft.confirmation) confirmation.hidden = true;
  }
  function onInput(event) {
    const control = event.target.closest('[data-seat-input]');
    if (!control || control.tagName === 'SELECT') return;
    const key = control.dataset.seatInput;
    if (key === 'newName' || key === 'newRule') { if (newDraft) newDraft[key === 'newName' ? 'name' : 'rule'] = control.value; return; }
    const seat = seats.find(item => item.id === selected);
    if (!seat) return;
    const draft = getDraft(seat);
    if (['name', 'rule', 'task', 'condition'].includes(key)) draft[key] = control.value;
    if (key === 'condition') { draft.caseId = ''; draft.confirmation = null; updateIssueControls(seat, draft); }
  }
  function onChange(event) {
    const control = event.target.closest('[data-seat-input="caseId"]');
    const seat = seats.find(item => item.id === selected);
    if (!control || !seat) return;
    const draft = getDraft(seat), existing = currentCases(seat, draft.chain).find(item => item.id === control.value);
    draft.caseId = existing ? existing.id : '';
    if (existing) draft.condition = existing.condition;
    draft.confirmation = null;
    render();
  }
  function onClick(event) {
    const control = event.target.closest('[data-seat-action]');
    if (!control || !root.contains(control)) return;
    const action = control.dataset.seatAction;
    if (action === 'select') { clearConfirmations(); selected = selected === control.dataset.seatId ? null : control.dataset.seatId; render(); return; }
    if (action === 'add') { clearConfirmations(); newDraft = newDraft ? null : { id: identifier(), name: '', rule: '' }; render(); return; }
    if (action === 'cancel-new') { newDraft = null; render(); return; }
    const seat = seats.find(item => item.id === selected);
    if (!seat) return;
    const draft = getDraft(seat);
    if (action === 'chain') { draft.chain = control.dataset.seatChain === 'aux' ? 'aux' : 'main'; draft.caseId = ''; draft.confirmation = null; }
    if (action === 'complete' || action === 'issue') { draft.panel = action; draft.confirmation = null; }
    if (action === 'edit') { draft.panel = 'edit'; draft.name = seat.name; draft.rule = seat.rule; draft.beforeName = seat.name; draft.beforeRule = seat.rule; draft.confirmation = null; }
    if (action === 'cancel') cancelDraft(seat);
    if (action === 'fail-review') {
      if (!draft.condition.trim()) { notify('请先填写情况'); return; }
      if (matchedCase(seat, draft)) { notify('这个情况已有允许判例'); return; }
      draft.confirmation = { chain: draft.chain, count: seat[draft.chain].count, generation: seat[draft.chain].generation, condition: draft.condition.trim() };
    }
    if (action === 'fail-cancel') draft.confirmation = null;
    if (action === 'fail-confirm') {
      const confirmation = draft.confirmation;
      if (!confirmation) return;
      if (confirmation.chain !== draft.chain || confirmation.condition !== draft.condition.trim() || confirmation.count !== seat[draft.chain].count || confirmation.generation !== seat[draft.chain].generation) { draft.confirmation = null; notify('记录已变化，请重新确认'); render(); return; }
      if (matchedCase(seat, draft)) { draft.confirmation = null; notify('这个情况已有允许判例，不能判定违规'); render(); return; }
      if (seat.records.length >= 10000 || seat[draft.chain].generation >= 1000000) { notify('记录已达到上限，请先导出备份'); return; }
      if (!commit(() => {
        addRecord(seat, draft.chain, 'failed', { note: confirmation.condition, oldCount: confirmation.count });
        seat[draft.chain].count = 0;
        seat[draft.chain].generation++;
      })) return;
      cancelDraft(seat); notify('已记录违规');
    }
    render();
  }
  function onSubmit(event) {
    const form = event.target.closest('[data-seat-form]');
    if (!form || !root.contains(form)) return;
    event.preventDefault();
    const kind = form.dataset.seatForm;
    if (kind === 'new') {
      if (!newDraft || !newDraft.name.trim() || !newDraft.rule.trim()) { notify('请填写名称和规则'); return; }
      if (seats.length >= 100) { notify('最多支持 100 个座位'); return; }
      if (!commit(() => seats.push({ id: newDraft.id, name: newDraft.name.trim(), rule: newDraft.rule.trim(), task: '', main: { count: 0, generation: 1 }, aux: { count: 0, generation: 1 }, cases: [], records: [] }))) return;
      newDraft = null; notify('已新增'); render(); return;
    }
    const seat = seats.find(item => item.id === selected);
    if (!seat) return;
    const draft = getDraft(seat);
    if (kind === 'edit') {
      const name = draft.name.trim(), rule = draft.rule.trim();
      if (!name || !rule) { notify('请填写名称和规则'); return; }
      if (seat.name !== draft.beforeName || seat.rule !== draft.beforeRule) { notify('内容已变化，请取消后重新编辑'); return; }
      if (name !== seat.name || rule !== seat.rule) {
        if (seat.records.length >= 10000) { notify('记录已达到上限，请先导出备份'); return; }
        if (!commit(() => {
          addRecord(seat, 'main', 'edited', { note: '修改启动规则', before: seat.name + '\n' + seat.rule, after: name + '\n' + rule });
          seat.name = name; seat.rule = rule;
        })) return;
      }
      cancelDraft(seat); notify('修改已保存');
    }
    if (kind === 'complete') {
      if (seat.records.length >= 10000) { notify('记录已达到上限，请先导出备份'); return; }
      if (seat[draft.chain].count >= 1000000) { notify('记录次数已达上限'); return; }
      if (!commit(() => {
        seat.task = draft.task.trim(); seat[draft.chain].count++;
        addRecord(seat, draft.chain, draft.chain === 'main' ? 'completed' : 'reservation_success', { task: seat.task, note: chainNames[draft.chain] + ' ' + seat[draft.chain].count });
      })) return;
      cancelDraft(seat); notify('已记录完成');
    }
    if (kind === 'issue') {
      const condition = draft.condition.trim();
      if (!condition) { notify('请先填写情况'); return; }
      const existing = matchedCase(seat, draft);
      if (seat.records.length >= 10000 || (!existing && seat.cases.length >= 2000)) { notify('记录已达到上限，请先导出备份'); return; }
      if (!commit(() => {
        if (!existing) seat.cases.unshift({ id: identifier(), at: timestamp(), chain: draft.chain, generation: seat[draft.chain].generation, condition });
        addRecord(seat, draft.chain, 'allowed', { note: condition });
      })) return;
      cancelDraft(seat); notify('已记录判例');
    }
    render();
  }
  function style() {
    if (document.getElementById('preview-seat-style')) return;
    const element = document.createElement('style'); element.id = 'preview-seat-style';
    element.textContent = `.ps-root .seat-choices{display:flex;flex-wrap:wrap;gap:14px;margin:28px 0}.ps-root .seat-choice{background:#fff;border:1px solid transparent;border-radius:18px;text-align:left;padding:22px;font-size:17px}.ps-root .seat-choice span{display:block;font-size:31px;margin-top:14px}.ps-root .seat-choice[aria-expanded=true]{border-color:#0071e3;box-shadow:0 0 0 1px #0071e3}.ps-root .page-heading .text{font-size:15px}.ps-root .ps-choices{display:flex;flex-wrap:wrap;gap:14px;margin:28px 0}.ps-root .seat-choice{width:150px;min-height:125px;overflow-wrap:anywhere}.ps-root .seat-choice[aria-expanded=true]{border-color:#0071e3;box-shadow:0 0 0 1px #0071e3}.ps-root .seat-choice[aria-expanded=true] span{color:#0071e3}.ps-root .ps-detail{margin-top:28px}.ps-root .ps-detail-head{display:flex;align-items:center;justify-content:space-between;gap:15px}.ps-root .ps-rule{white-space:pre-wrap;overflow-wrap:anywhere;margin:12px 0 25px;color:#6e6e73;font-size:16px;line-height:1.9}.ps-root .ps-metric{text-align:center;margin:25px 0 15px}.ps-root .ps-metric .segments{width:max-content;min-width:185px;max-width:100%;margin:auto}.ps-root .ps-value{font-size:70px;line-height:1.2;letter-spacing:-.06em;font-variant-numeric:tabular-nums;margin:30px 0}.ps-root .ps-actions{display:flex;align-items:center;flex-wrap:wrap;gap:20px;margin-top:22px}.ps-root .ps-form{margin-top:20px}.ps-root .ps-form:not(.ps-new){border-top:1px solid #e5e5ea;padding-top:8px}.ps-root .ps-label{display:block;font-size:13px;color:#6e6e73;margin:17px 0 9px}.ps-root .ps-form textarea,.ps-root .ps-form input,.ps-root .ps-form select{width:100%;border:1px solid #d8d8dd;border-radius:13px;background:white;color:#1d1d1f;padding:12px 14px;font-size:16px;line-height:1.8;box-sizing:border-box}.ps-root .ps-form textarea{min-height:110px;resize:vertical}.ps-root .ps-form input{min-height:47px}.ps-root .ps-form textarea::placeholder{color:#98989e}.ps-root .ps-danger{color:#c43a32}.ps-root .ps-danger-button{background:#d93c32}.ps-root .ps-help{color:#86868b;font-size:12px;line-height:1.8;margin:15px 0 0}.ps-root .ps-confirmation{border-top:1px solid #e5e5ea;margin-top:25px;padding-top:21px}.ps-root .ps-confirmation>p{font-size:14px;color:#6e6e73;line-height:1.8;margin:0}.ps-root .ps-disclosures{margin-top:24px}.ps-root .ps-history{background:white;border-radius:18px;padding:0 26px;margin-bottom:12px}.ps-root .ps-history summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:63px;cursor:pointer;list-style:none;font-size:15px}.ps-root .ps-history summary::-webkit-details-marker{display:none}.ps-root .ps-history summary>span{font-size:22px;color:#86868b}.ps-root .ps-history[open] summary>span{transform:rotate(90deg)}.ps-root .ps-history ul{list-style:none;margin:0;padding:0 0 10px}.ps-root .ps-history li{padding:18px 0;border-top:1px solid #e5e5ea;font-size:14px;line-height:1.8;overflow-wrap:anywhere}.ps-root .ps-history time{display:block;color:#86868b;font-size:11px;margin-bottom:7px}.ps-root .ps-history small{font-size:11px;color:#86868b}.ps-root .ps-history p{margin:7px 0 0;white-space:pre-wrap;color:#6e6e73;font-size:14px;line-height:1.8}.ps-root .ps-empty{font-size:13px;color:#86868b;padding:8px 0 24px;line-height:1.8}.ps-root .ps-version{margin-top:12px}.ps-root .ps-new{margin-bottom:28px}@media(max-width:600px){.ps-root .ps-choices{gap:11px}.ps-root .seat-choice{width:calc((100% - 22px)/3);min-width:88px;min-height:113px;padding:17px 13px;font-size:15px}.ps-root .seat-choice span{font-size:28px}.ps-root .ps-value{font-size:63px}.ps-root .ps-history{padding:0 22px}}`;
    document.head.appendChild(element);
  }
  window.PreviewSeats = {
    init(options) {
      if (!options || !options.root) throw new Error('PreviewSeats requires a root element');
      const nextClock = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
      const initial = validate(options.seats === undefined ? defaultSeats(String(nextClock())) : options.seats);
      root = options.root; notify = typeof options.toast === 'function' ? options.toast : () => {}; clock = typeof options.now === 'function' ? options.now : () => new Date().toISOString(); persist = typeof options.onChange === 'function' ? options.onChange : () => true;
      seats = initial; selected = null; newDraft = null; drafts.clear(); style();
      if (boundRoot !== root) {
        root.addEventListener('input', onInput); root.addEventListener('change', onChange); root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit); boundRoot = root;
      }
      render();
    },
    snapshot() { return copy(seats); },
    replace(value, options = {}) {
      const checked = validate(value);
      seats = checked;
      if (options.preserveDrafts) {
        clearConfirmations();
        if (!seats.some(seat => seat.id === selected)) selected = null;
      } else { selected = null; newDraft = null; drafts.clear(); }
      render();
    },
    clearConfirmations() { clearConfirmations(); render(); },
    render,
  };
}());
