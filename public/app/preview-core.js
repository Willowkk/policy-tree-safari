/* Audited local preview. Every business change validates and persists before UI success. */
(function () {
  'use strict';
  const L = window.PreviewLedger, B = window.PreviewBackup, R = window.PreviewRuntime, S = window.PreviewSeed;
  const clock = () => R.now();
  const clone = value => JSON.parse(JSON.stringify(value));
  const dayOf = L.dayOf, shiftDay = L.shiftDay;
  let yesterday = shiftDay(TODAY, -1), maintenance = {}, backupExtras = {};
  const library = [], treeHistory = [];
  let libraryOpen = false, candidateDraft = null, pendingImport = null, store = null, lastState = null, loading = true;
  let editExpected = null, candidateExpected = null, issue = null, importRequest = 0, readableState = false;
  let canLock = typeof navigator.locks?.request === 'function', writerOwned = false, writerPending = false, releaseWriter = null;
  const statusChanges = new EventTarget();
  const storageFailures = new Set(['STORAGE_UNAVAILABLE', 'STORAGE_REMOVED', 'STORAGE_CORRUPT', 'STORAGE_WRITE_FAILED', 'CLOCK_REVERSED']);
  let statusChangePending = false;
  const fail = message => { throw new Error(message); };
  const displayAt = value => {
    if (!value) return '未记录';
    const raw = String(value); if (!raw.includes('T')) return raw;
    return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(raw));
  };
  function refreshClock() { TODAY = R.day(); yesterday = shiftDay(TODAY, -1); if($('observation-date'))$('observation-date').max=TODAY; const ending=dialog?.querySelector('[data-core-form=violate] input[name=day]');if(ending)ending.max=TODAY; }
  function event(state, type, node, at, extra = {}) {
    state.treeHistory.push({ id: uid(), type, at, day: dayOf(at), ...(node ? { policyId: node.id, policyName: node.name } : {}), ...extra });
  }
  function createSeed() {
    return B.validate({date:TODAY,nodes:[],archived:[],observations:[],seats:[],library:[],treeHistory:[],closedRounds:[],maintenance:{confirmedThrough:'',lastSubmittedOn:null,activationDates:[],latestObservedDay:TODAY,latestObservedAt:clock()}});
  }

  function showError(error) {
    const box = $('preview-save-error'); box.hidden = false;
    box.querySelector('span').textContent = error?.message || String(error); issue = error;
    notifyStatus();
  }
  function clearError() { $('preview-save-error').hidden = true; issue = null; }
  function applyState(next, replaceSeats = false, preserveDrafts = false) {
    lastState = clone(next); backupExtras = clone(next);
    nodes.splice(0, nodes.length, ...clone(next.nodes)); archived.splice(0, archived.length, ...clone(next.archived)); observations.splice(0, observations.length, ...clone(next.observations));
    library.splice(0, library.length, ...clone(next.library)); treeHistory.splice(0, treeHistory.length, ...clone(next.treeHistory)); maintenance = clone(next.maintenance);
    if (replaceSeats) window.PreviewSeats.replace(next.seats, { preserveDrafts });
    if (!nodes.some(node => node.id === selectedNode)) selectedNode = null;
  }
  function snapshotState() { return clone(lastState || { date: TODAY, nodes: [], archived: [], observations: [], seats: [], library: [], treeHistory: [], closedRounds: [], maintenance: { confirmedThrough: '', lastSubmittedOn: null, activationDates: [] } }); }
  function renderAll(center = false) { renderTree(center); renderGrowth(); renderArchives(); renderToday(); }
  function announceSettled(previous, next) {
    const old = new Set((previous?.archived || []).map(node => node.id));
    if (next.archived.some(node => node.type === 'missed_maintenance' && !old.has(node.id))) toast('漏维护，上一轮已结束；完整内容保存在过往轮次。');
  }
  function commit(transform, options = {}) {
    refreshClock();
    if(!writerOwned){showError(new Error(canLock?'另一个窗口正在使用这份记录，当前暂停写入；关闭或离开那个窗口后重试。':'当前环境无法安全锁定本机记录，已暂停写入以保护历史。可以导出备份；请从原网址在支持的浏览器中打开。'));return false;}
    const result = store.transact((state,at,previous)=>{const next=transform(state,at,previous)||state;return options.readOnly?next:S.changed(next);}, { settleFirst: options.settleFirst !== false });
    if (!result.ok) { if(result.settled&&result.state){applyState(result.state);renderAll();announceSettled(result.previous,result.state);} showError(result.error); return false; }
    const visibleChanged = JSON.stringify([lastState?.date,lastState?.nodes,lastState?.archived,lastState?.observations,lastState?.library,lastState?.treeHistory,lastState?.seats]) !== JSON.stringify([result.state.date,result.state.nodes,result.state.archived,result.state.observations,result.state.library,result.state.treeHistory,result.state.seats]);
    applyState(result.state, !!options.replaceSeats); readableState = true; clearError();
    // Reading/settling an unchanged tree must not replace a summary before its native toggle.
    if (!options.readOnly || visibleChanged) renderAll(!!options.center);
    if (options.announce !== false) announceSettled(result.previous, result.state);
    notifyStatus();
    return true;
  }
  function boundary() { if (loading) return false; return commit(state => state, {readOnly:true}); }
  function usedToday(state = lastState, day = TODAY) { return !!state && (state.maintenance.activationDates.includes(day) || state.treeHistory.some(item => item.type === 'activated' && (item.day || dayOf(item.at)) === day) || [...state.nodes, ...state.archived].some(node => dayOf(node.activatedAt, node.legacyTimezone || 'Asia/Shanghai') === day)); }
  function nightlyStatus(day) {
    const target = shiftDay(day, -1);
    if (treeHistory.some(item => item.type === 'maintained' && item.day === target && dayOf(item.at) === day)) return 'confirmed';
    return nodes.some(node => dayOf(node.activatedAt) <= target) ? 'pending' : 'none';
  }
  function getStatusSummary() {
    const day = R.day(), nightly = nightlyStatus(day);
    const pillars = { ability: 0, vitality: 0, presence: 0 };
    for (const node of nodes) if (!node.directionUnassigned) pillars[node.direction]++;
    let maxMaintainedRound = 0;
    for (const node of [...nodes, ...archived]) maxMaintainedRound = Math.max(maxMaintainedRound, node.days);

    const seats = (lastState?.seats || []).map(seat => {
      const violated = chain => seat[chain].count === 0 && seat.records.some(record =>
        record.type === 'failed' && record.chain === chain && record.generation === seat[chain].generation - 1);
      return { name: seat.name, mainGeneration: seat.main.generation, auxGeneration: seat.aux.generation,
        mainViolated: violated('main'), auxViolated: violated('aux') };
    });
    const violated = seats.filter(seat => seat.mainViolated || seat.auxViolated).length;
    return {
      nightlyStatus: nightly, needsNightlyConfirm: nightly === 'pending', dailyAllowanceLeft: usedToday(lastState, day) ? 0 : 1,
      activeNodesCount: nodes.length, maxMaintainedRound, pillars,
      seatsSummary: { total: seats.length, healthy: seats.length - violated, violated, seats },
    };
  }
  function writerStatus() {
    if (loading) return 'loading';
    return writerOwned && !storageFailures.has(issue?.code) ? 'primary' : 'readonly';
  }
  function notifyStatus() {
    if (statusChangePending) return;
    statusChangePending = true;
    queueMicrotask(() => {
      statusChangePending = false;
      statusChanges.dispatchEvent(new Event('change'));
    });
  }
  function subscribe(listener) {
    statusChanges.addEventListener('change', listener);
    return () => statusChanges.removeEventListener('change', listener);
  }
  function currentTrial() { return library.find(item => item.status === 'trial'); }
  function meaningfulEvents() { return treeHistory.filter(item => ['activated', 'violate', 'violated', 'dependent_return', 'missed_maintenance', 'reflection'].includes(item.type) || (item.type === 'edited' && ((item.note || '').trim() || (item.before || '').trim() !== (item.after || '').trim()))); }
  const style = document.createElement('style');
  style.textContent = '.preview-library{margin-top:20px;padding:24px;background:white;border-radius:21px}.preview-library h2{font-size:17px}.core-row{display:flex;align-items:center;justify-content:space-between;gap:18px;min-height:63px;border-bottom:1px solid var(--line)}.core-row:last-child{border:0}.core-choice{flex:1;text-align:left;min-height:54px;padding:13px 0;font-size:15px;line-height:1.7}.core-choice small{display:block;color:var(--muted);font-size:11px}.core-library-head{display:flex;align-items:center;justify-content:space-between;gap:15px}.core-disclosure{margin-top:22px}.core-disclosure>summary{cursor:pointer;min-height:44px;padding:13px 0;color:var(--secondary);font-size:13px}.core-actions{display:flex;flex-wrap:wrap;align-items:center;gap:20px;margin-top:20px}.core-form label{display:block;font-size:13px;color:var(--secondary);margin-top:17px}.core-form input,.core-form textarea,.core-form select{width:100%;font-size:16px;line-height:1.8;border:1px solid #d2d2d7;border-radius:12px;padding:11px 13px;background:white;color:var(--ink);margin-top:8px}.core-form textarea{min-height:110px;resize:vertical}.core-error{font-size:13px;line-height:1.8;color:#b42318;padding-top:12px;white-space:pre-wrap}.core-note{font-size:12px;line-height:1.9;color:var(--muted);margin-top:15px}.core-trial{margin-top:20px}.core-trial p{white-space:pre-wrap}.core-history{max-width:650px;margin:22px auto;padding:5px 24px;border-radius:20px;background:white;font-size:14px}.core-history>summary{cursor:pointer;min-height:54px;padding:17px 0;list-style:none}.core-history article{border-top:1px solid var(--line);padding:19px 0;line-height:1.8}.core-history time{font-size:11px;color:var(--muted);display:block;margin-bottom:8px}.core-history p{font-size:13px;white-space:pre-wrap;color:var(--secondary);margin-top:9px}.core-danger{color:#b42318}.core-review{margin-top:20px;padding:23px;background:white;border-radius:20px}.core-review p{font-size:13px;line-height:1.9;color:var(--secondary);margin-bottom:10px}.core-compact{font-size:12px;line-height:1.8;color:var(--muted);margin-top:12px}.core-snapshot{white-space:pre-wrap;font-size:15px;line-height:1.8;margin:15px 0}.core-menu-title{display:flex;justify-content:space-between;gap:18px}.core-menu-title h1{align-self:center}@media(max-width:600px){.preview-library{padding:22px}.core-history{padding:5px 22px}}';
  document.head.appendChild(style);
  const dialog = document.createElement('dialog'); dialog.id = 'core-dialog'; dialog.setAttribute('aria-labelledby', 'core-title'); policyTreeWorkspace.appendChild(dialog);
  function showDialog(title, body) { dialog.innerHTML = `<div class="sheet"><header class="sheet-header"><h2 id="core-title">${esc(title)}</h2><button type="button" class="close-sheet" data-core-action="close-dialog" aria-label="关闭${esc(title)}">×</button></header>${body}</div>`; dialog.showModal(); }
  function directions(value) { return Object.entries(names).map(([key, text]) => `<option value="${key}" ${value === key ? 'selected' : ''}>${text}</option>`).join(''); }
  function formError(text) { const field = dialog.querySelector('[data-core-error]'); if (field) field.textContent = text; else toast(text); }
  const originalArchives = renderArchives;
  renderArchives = function () {
    originalArchives();
    let history = $('core-history');
    if (!history) { history = document.createElement('details'); history.id = 'core-history'; history.className = 'core-history'; $('tree-view').appendChild(history); }
    const labels = { activated: '点亮', edited: '修改', violate: '违反', violated: '违反', dependent_return: '随父节点结束', missed_maintenance: '漏维护，本轮结束', reflection: '复盘' };
    const events = meaningfulEvents(); history.hidden = !events.length;
    history.innerHTML = '<summary>记录　›</summary>' + [...events].reverse().map(item => `<article><time>${esc(item.day || dayOf(item.at))}</time><strong>${esc(item.policyName || '国策树')} · ${labels[item.type] || esc(item.type)}</strong>${item.note ? `<p>${esc(item.note)}</p>` : ''}${item.type === 'edited' ? `<p>修改前：${esc(item.before)}<br>修改后：${esc(item.after)}</p>` : ''}</article>`).join('');
  };
  renderNodeDetail = function () {
    const node = nodes.find(item => item.id === selectedNode); $('node-detail').hidden = !node; if (!node) return;
    $('node-detail').innerHTML = `<dl class="meta"><div class="wide"><dt class="content-heading"><span>内容 · ${node.directionUnassigned ? '方向待确认' : names[node.direction]}</span><button type="button" class="text" data-core-action="edit-node" data-id="${esc(node.id)}">修改</button></dt><dd><p class="detail-rule">${esc(node.rule)}</p></dd></div><div><dt>点亮时间</dt><dd>${esc(displayAt(node.activatedAt))}</dd></div><div><dt>已坚持</dt><dd>${node.legacyMaintenanceUnknown ? (node.days ? '已确认 ' + node.days + ' 天；早期未记录' : '旧版未记录') : node.days + ' 天'}</dd></div><div class="wide"><dt>修改记录</dt><dd>${(node.changes || []).filter(change => (change.note || '').trim() || (change.before || '').trim() !== (change.after || '').trim()).map(change => `<div class="change-entry"><time>${esc(displayAt(change.at))}</time>修改前：${esc(change.before)}<br>修改后：${esc(change.after)}</div>`).join('') || '<span class="muted">暂无修改</span>'}</dd></div></dl><div class="detail-actions"><button type="button" class="text" data-action="observe-node" data-id="${esc(node.id)}">记个变化</button><button type="button" class="text" data-core-action="reflect" data-id="${esc(node.id)}">复盘</button><button type="button" class="text core-danger" data-core-action="violate" data-id="${esc(node.id)}">记录违反</button></div>`;
  };
  const originalSnapshot = showSnapshot;
  showSnapshot = function (node) {
    originalSnapshot({ ...node, activatedAt: displayAt(node.activatedAt) });
    const notes = (node.reflections || []).map(item => `<p class="core-note">${esc(displayAt(item.at))}<br>${esc(item.note)}</p>`).join('');
    const changes = (node.changes || []).map(item => `<p class="core-note">${esc(displayAt(item.at))}<br>修改前：${esc(item.before)}<br>修改后：${esc(item.after)}</p>`).join('');
    const confirmations = (node.confirmations || []).map(item => `<p class="core-note">${esc(item.day)} · ${item.activation ? '点亮当天' : '维护成功'}</p>`).join('');
    $('snapshot-body').insertAdjacentHTML('beforeend', `${changes ? `<details class="core-disclosure"><summary>修改记录</summary>${changes}</details>` : ''}${confirmations ? `<details class="core-disclosure"><summary>维护记录</summary>${confirmations}</details>` : ''}${notes ? `<details class="core-disclosure"><summary>复盘</summary>${notes}</details>` : ''}`);
  };
  function renderToday() {
    const trial = currentTrial();
    const activated = [...treeHistory].reverse().find(item => item.type === 'activated' && item.day === TODAY);
    const nightly = nightlyStatus(TODAY);
    const confirmed = nightly === 'confirmed', eligible = nightly === 'pending';
    const legacyNotice = nodes.some(node=>node.legacyMaintenanceUnknown) ? '<p class="core-note" style="margin:0 0 20px">旧版没有逐日维护记录，历史天数标为未知。新维护规则从升级当天启用。</p>' : '';
    $('today-view').innerHTML = `<header class="page-heading core-menu-title"><h1>今日</h1><button type="button" class="text" data-core-action="toggle-library" aria-expanded="${libraryOpen}">候选库</button></header>${legacyNotice}<div class="quiet-card"><h2>昨晚的维护</h2><p>${dateLabel(yesterday)}</p><button type="button" class="primary" data-core-action="maintain" ${confirmed || !eligible ? 'disabled' : ''}>${confirmed ? dateLabel(yesterday) + '已确认' : eligible ? '昨晚全部维护成功' : '昨晚没有需维护的节点'}</button></div><div class="quiet-card core-trial">${activated ? `<h2>${esc(activated.policyName)}</h2><p>${esc(nodes.find(node => node.id === activated.policyId)?.rule || '本轮已经结束，点亮历史保留。')}</p><button type="button" class="primary" disabled>今天已点亮</button>` : trial ? `<h2>${esc(trial.name)}</h2><p>${esc(trial.rule)}</p><div class="core-actions"><button type="button" class="primary" data-core-action="${trial.trialDate !== TODAY ? 'continue-trial' : 'place-node'}">${trial.trialDate !== TODAY ? '今天继续尝试' : '我做到了'}</button><button type="button" class="text" data-core-action="switch-trial">换一条</button></div>` : `<h2>选择一条候选</h2><div class="core-actions"><button type="button" class="primary" data-core-action="open-library">选择</button></div>`}</div><section class="preview-library" id="core-library" ${libraryOpen ? '' : 'hidden'}><div class="core-library-head"><h2>候选库</h2><button type="button" class="text" data-core-action="new-candidate">写一条</button></div>${library.filter(item => item.status === 'ready').map(item => `<div class="core-row"><button type="button" class="core-choice" data-core-action="choose-candidate" data-id="${esc(item.id)}" ${usedToday() ? 'disabled' : ''}>${esc(item.name)}<small>${names[item.direction]}</small></button><button type="button" class="text" data-core-action="edit-candidate" data-id="${esc(item.id)}">修改</button></div>`).join('') || '<p class="core-note">暂无候选</p>'}${['draft', 'returned'].map(status => { const items = library.filter(item => item.status === status); return items.length ? `<details class="core-disclosure"><summary>${status === 'draft' ? '草稿' : '已退回'}</summary>${items.map(item => `<div class="core-row"><button type="button" class="core-choice" data-core-action="${status === 'draft' ? 'edit-candidate' : 'restore-candidate'}" data-id="${esc(item.id)}">${esc(item.name || '未命名')}<small>${status === 'draft' ? '继续填写' : '放回候选库'}</small></button>${status === 'returned' ? `<button type="button" class="text" data-core-action="reflect-archive" data-id="${esc(item.sourceRoundId || '')}">复盘</button>` : `<button type="button" class="text core-danger" data-core-action="delete-draft" data-id="${esc(item.id)}">删除</button>`}</div>`).join('')}</details>` : ''; }).join('')}</section>`;
  }
  function candidateEditor(item) {
    candidateDraft = item ? clone(item) : { id: uid(), name: '', rule: '', direction: treeDirection === 'all' ? 'ability' : treeDirection, related: [], status: 'draft', suggestedParentId: null };
    showDialog('写一条国策', `<form class="core-form" data-core-form="candidate"><label for="core-name">名称</label><input id="core-name" name="name" maxlength="160" value="${esc(candidateDraft.name)}"><label for="core-rule">规则</label><textarea id="core-rule" name="rule" maxlength="20000">${esc(candidateDraft.rule)}</textarea><label for="core-direction">主要方向</label><select id="core-direction" name="direction">${directions(candidateDraft.direction)}</select><details class="core-disclosure"><summary>模板提示</summary><p class="core-note">当……时，我会……。如果……，则……。</p></details><fieldset class="core-related"><legend>其他关联方向（选填）</legend>${Object.entries(names).map(([key,label])=>`<label><input type="checkbox" name="related" value="${key}" ${(candidateDraft.related||[]).includes(key)?'checked':''}> ${label}</label>`).join('')}</fieldset><p class="core-error" data-core-error role="alert"></p><div class="core-actions"><button class="primary" type="submit">放进候选库</button><button type="button" class="text" data-core-action="save-draft">存为草稿</button><button type="button" class="text" data-core-action="close-dialog">取消</button></div></form>`);
  }
  function placement() {
    const trial = currentTrial(); if (!trial) return;
    showDialog('选择父节点', `<form class="core-form" data-core-form="activate"><label for="core-parent">父节点</label><select id="core-parent" name="parent" required><option value="" selected disabled>选择挂载位置</option><option value="__root__">顶层（无父节点）</option>${nodes.map(node => `<option value="${esc(node.id)}">${esc(node.name)}</option>`).join('')}</select><p class="core-error" data-core-error role="alert"></p><div class="core-actions"><button type="submit" class="primary">确认点亮</button><button type="button" class="text" data-core-action="close-dialog">取消</button></div></form>`);
  }
  function affectedNodes(id) {
    const included = new Set([id]); let changed = true;
    while (changed) { changed = false; nodes.forEach(node => { if (included.has(node.parent) && !included.has(node.id)) { included.add(node.id); changed = true; } }); }
    return nodes.filter(node => included.has(node.id));
  }

  function showArchivedFacts(node) {
    const container = $('snapshot-body');
    const parent = [...nodes, ...archived].find(item => item.id === node.parent);
    const extra = [
      node.recordedAt ? ['实际结算时间', displayAt(node.recordedAt)] : null,
      node.lastConfirmedDate ? ['最后确认日期', node.lastConfirmedDate] : null,
      node.missedSubmissionDate ? ['漏确认日', node.missedSubmissionDate] : null,
      node.triggeredByMissingDate ? ['未维护日期', node.triggeredByMissingDate] : null,
      node.elapsedCalendarDays !== undefined ? ['本轮历时', node.elapsedCalendarDays + ' 个自然日'] : null,
      node.parent ? ['当时父节点', parent?.name || node.parent] : null,
    ].filter(Boolean);
    container.insertAdjacentHTML('beforeend', `<dl class="snapshot-meta">${extra.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`);
  }
  const showStoredSnapshot = showSnapshot;
  showSnapshot = node => { showStoredSnapshot(node); showArchivedFacts(node); };
  function saveCandidate(status) {
    const form = dialog.querySelector('form'), value = new FormData(form);
    const name = String(value.get('name') || '').trim(), rule = String(value.get('rule') || '').trim();
    if (status === 'ready' && (!name || !rule)) { formError('请填写名称和规则。'); return; }
    const direction=String(value.get('direction')); const entry = { ...clone(candidateDraft), name, rule, direction, related:value.getAll('related').filter(key=>names[key]&&key!==direction), status };
    const saved = commit(state => {
      const current = state.library.find(item => item.id === entry.id);
      if (candidateExpected && (!current || current.name !== candidateExpected.name || current.rule !== candidateExpected.rule || current.status !== candidateExpected.status)) fail('这条候选已在其他页面修改，请保留文字后重新打开。');
      if (current) state.library[state.library.indexOf(current)] = entry; else state.library.push(entry);
      return state;
    });
    if (!saved) { formError(store.error()?.message || '候选尚未保存。'); return; }
    if (saved) { dialog.close(); candidateDraft = null; candidateExpected = null; libraryOpen = true; renderToday(); toast(status === 'draft' ? '草稿已保存' : '已加入候选库'); }
  }
  function snapshotDraftNode(id) { return nodes.find(node => node.id === id) || archived.find(node => node.id === id); }
  function maintain() {
    const before = snapshotState();
    if (commit((state, at) => L.maintain(state, at), { settleFirst: false })) {
      const closed = lastState.archived.length > before.archived.length;
      if (!closed && lastState.treeHistory.length > before.treeHistory.length) toast('昨晚的维护已确认');
    }
  }
  function renderSettings() {
    ++importRequest;
    const updateControls = R.production ? `
      <button type="button" class="settings-row" data-core-action="check-update">检查更新</button>
      <p class="small-label" id="core-update-status" role="status" hidden></p>` : '';
    $('settings-view').innerHTML = `
      <header class="page-heading"><h1>设置</h1></header>
      <div class="quiet-card">
        <button type="button" class="settings-row" data-core-action="export"><span>导出 JSON</span><span class="chevron">›</span></button>
        <button type="button" class="settings-row" data-core-action="import"><span>导入 JSON</span><span class="chevron">›</span></button>
        ${updateControls}
      </div>
      <input id="core-import-file" type="file" accept=".json,application/json" aria-label="选择 JSON 备份" hidden>
      <p class="core-error" id="core-backup-error" role="alert"></p>
      <section id="core-import-review" hidden class="core-review"></section>
      <p class="settings-note">数据仅保存在本机。JSON 包含当前树、过往轮次、维护与修改记录、成长观察、候选库，以及全部座位的主链、预约链、判例和历史。</p>`;
    $('core-import-file').addEventListener('change', async inputEvent => {
      const request = ++importRequest;
      const file = inputEvent.target.files[0]; inputEvent.target.value = ''; pendingImport = null; $('core-import-review').hidden = true; $('core-backup-error').textContent = ''; if (!file) return;
      try {
        if (!/\.json$/i.test(file.name)) fail('只支持 JSON 文件。'); if (file.size > 20 * 1024 * 1024) fail('备份文件需小于 20 MB。');
        const content = await file.text();
        if (request !== importRequest) return;
        const backup = window.CvpShell?.parseBackup(content);
        const policyData = backup?.payload.policy_tree;
        if (backup && (policyData?.format !== 'policy-tree-backup' || policyData.version !== 3)) {
          fail('Policy Tree 备份需包含完整的 v3 数据。');
        }
        const incoming = validateImport(B.parse(backup ? JSON.stringify(policyData) : content));
        const pristine = S.isPristine(lastState);
        pendingImport = { incoming, migrated: backup?.migrated };
        const review = $('core-import-review'); review.hidden = false;
        review.innerHTML = `<p>文件已校验：当前节点 ${incoming.nodes.length} 个，过往轮次 ${incoming.archived.length} 个，成长观察 ${incoming.observations.length} 条，神圣座位 ${incoming.seats.length} 个。</p><p>合并新增记录；当前内容保留本机版本，已结束轮次不会复活。若备份也已漏维护，会先结算归档。</p>${pristine?'<label class="core-compact" style="display:flex;gap:10px;align-items:flex-start"><input id="core-import-empty" type="checkbox" checked> 替换未使用示例，在空白空间恢复备份</label>':''}<p class="core-compact">导入成功后会关闭当前未保存的编辑草稿。</p>${backup?.migrated ? '<p>确认后将迁移到 CVP Kits。</p>' : ''}${incoming.importNotice ? `<p>${esc(incoming.importNotice)}</p>` : ''}<div class="core-actions"><button type="button" class="primary" data-core-action="confirm-import">确认导入</button><button type="button" class="text" data-core-action="cancel-import">取消</button></div>`;
      } catch (error) { if (request === importRequest) $('core-backup-error').textContent = error.message; }
    });
  }
  async function checkAppUpdate(button) {
    const status = $('core-update-status');
    status.hidden = false;
    const pwa = window.CvpPwa;
    if (!pwa) {
      status.textContent = '当前环境无法检查更新。';
      return;
    }
    status.textContent = '正在检查更新…';
    button.disabled = true;
    try {
      const result = await pwa.checkForUpdate();
      status.textContent = {
        waiting: '新版本已准备好。请在提示中点「更新」。',
        installing: '正在准备应用资源，请稍候。',
        current: '未发现新版本。',
      }[result];
    } catch (_) {
      status.textContent = '暂时无法检查更新，请确认联网后重试。';
    } finally {
      button.disabled = false;
    }
  }
  function mergeImport(local, incoming, at, emptyRestore) {
    return L.settle(B.merge(emptyRestore ? S.emptyForRestore(local) : local, incoming), at);
  }
  function validateImport(data, options = {}) {
    const incoming = B.validate(data);
    if (!boundary()) throw issue || new Error('请先读取本机记录。');
    B.validate(mergeImport(lastState, incoming, clock(), options.emptyRestore ?? S.isPristine(lastState)));
    return incoming;
  }
  function importData(data, options = {}) {
    const incoming = B.validate(data);
    const saved = commit((state, at) => mergeImport(state, incoming, at, options.emptyRestore), { replaceSeats: true, center: true });
    if (!saved) throw issue || new Error('导入尚未保存。');
    pendingImport = null; candidateDraft = null; candidateExpected = null; editExpected = null; selectedNode = null; expandedObservation = null; composeLinks = []; composeThread = null; composePrevious = null;
    for (const open of policyTreeWorkspace.querySelectorAll('dialog[open]')) open.close();
    renderAll(true); renderSettings();
  }
  function confirmImport() {
    if (!pendingImport) return;
    const { incoming, migrated } = pendingImport;
    try {
      importData(incoming, { emptyRestore: !!$('core-import-empty')?.checked });
      toast(migrated ? '已将旧版单体备份迁移至 CVP Kits，并保存到本机' : 'JSON 已合并并保存到本机');
    } catch (error) { $('core-backup-error').textContent = error.message; }
  }
  function exportData() {
    boundary(); // On write failure, export the last valid snapshot.
    if (!readableState) throw issue || new Error('尚未读取可导出的本机记录。');
    return JSON.parse(B.serialize(snapshotState()));
  }
  async function exportJSON() {
    try {
      const shell = window.CvpShell;
      const downloaded = () => toast(issue ? '已导出最后可用记录；本机保存错误仍需处理' : '已发起完整 JSON 下载');
      if (shell) {
        const result = await shell.saveBackup(shell.exportBackup());
        if (result === 'shared') toast('请在分享菜单中存储 JSON');
        if (result === 'downloaded') downloaded();
        return;
      }
      const content = JSON.stringify(exportData(), null, 2);
      const file = new File([content], 'policy-tree-' + TODAY + '.json', { type: 'application/json' });
      let canShare = false; try { canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] }); } catch (_) {}
      if (canShare && navigator.share) { try { await navigator.share({ files: [file], title: 'Policy Tree JSON' }); toast('请在分享菜单中存储 JSON'); return; } catch (error) { if (error.name === 'AbortError') return; } }
      const url = URL.createObjectURL(file); const link = document.createElement('a'); link.href = url; link.download = file.name; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); downloaded();
    } catch (error) { $('core-backup-error').textContent = error.message; }
  }
  function openEdit(id) {
    const node = nodes.find(item => item.id === id); if (!node) return;
    editExpected = { id, rule: node.rule, direction: node.direction, related: clone(node.related || []) };
    showDialog('修改内容', `<form class="core-form" data-core-form="edit-node" data-id="${esc(id)}"><label for="core-edit-rule">内容</label><textarea id="core-edit-rule" name="rule" maxlength="20000" required>${esc(node.rule)}</textarea><label for="core-edit-direction">主要方向</label><select id="core-edit-direction" name="direction" required>${node.directionUnassigned ? '<option value="" disabled selected>选择方向</option>' : ''}${directions(node.directionUnassigned ? '' : node.direction)}</select><fieldset class="core-related"><legend>其他关联方向（选填）</legend>${Object.entries(names).map(([key, label]) => `<label><input type="checkbox" name="related" value="${key}" ${(node.related || []).includes(key) ? 'checked' : ''}> ${label}</label>`).join('')}</fieldset><p class="core-error" data-core-error role="alert"></p><div class="core-actions"><button type="submit" class="primary">保存</button><button type="button" class="text" data-core-action="close-dialog">取消</button></div></form>`);
  }
  function choose(id) {
    const saved=commit((state, at) => { if (usedToday(state)) fail('今天已经点亮过一条。'); const item = state.library.find(entry => entry.id === id); if (!item || item.status !== 'ready') fail('请重新选择候选。'); state.library.filter(entry => entry.status === 'trial').forEach(entry => entry.status = 'ready'); item.status = 'trial'; item.trialDate = dayOf(at); event(state, 'chosen', item, at); return state; });
    if(saved){libraryOpen = false; renderToday();}
  }
  policyTreeWorkspace.addEventListener('click', inputEvent => {
    const control = inputEvent.target.closest('[data-core-action]'); if (!control) return; const action = control.dataset.coreAction, id = control.dataset.id;
    if (action === 'close-dialog') dialog.close();
    if (action === 'toggle-library') { libraryOpen = !libraryOpen; renderToday(); }
    if (action === 'open-library') { libraryOpen = true; renderToday(); }
    if (action === 'new-candidate') { candidateExpected = null; candidateEditor(); }
    if (action === 'edit-candidate') { const item = library.find(entry => entry.id === id); candidateExpected = item ? { name: item.name, rule: item.rule, status: item.status } : null; candidateEditor(item); }
    if (action === 'save-draft') saveCandidate('draft');
    if (action === 'choose-candidate') choose(id);
    if (action === 'switch-trial') { if (commit(state => { const trial = state.library.find(item => item.status === 'trial'); if (trial) trial.status = 'ready'; return state; })) { libraryOpen = true; renderToday(); } }
    if (action === 'restore-candidate') commit((state, at) => { const item = state.library.find(entry => entry.id === id); if (!item || item.status !== 'returned') fail('这条国策已不在退回列表。'); item.status = 'ready'; event(state, 'restored', item, at); return state; });
    if (action === 'delete-draft') { if (window.confirm('删除这条草稿？已点亮或归档的国策不会删除。')) commit(state => { const item = state.library.find(entry => entry.id === id); if (!item || item.status !== 'draft') fail('只能删除草稿。'); state.library = state.library.filter(entry => entry.id !== id); return state; }); }
    if (action === 'continue-trial') commit((state, at) => { if (usedToday(state)) fail('今天已经点亮过一条。'); const trial = state.library.find(item => item.status === 'trial'); if (!trial) fail('请先选择候选。'); trial.trialDate = dayOf(at); event(state, 'chosen', trial, at); return state; });
    if (action === 'place-node') placement();
    if (action === 'maintain') maintain();
    if (action === 'edit-node') openEdit(id);
    if (action === 'violate') { const affected = affectedNodes(id); if (!affected.length) return; showDialog('记录违反', `<form class="core-form" data-core-form="violate" data-id="${esc(id)}"><p class="comparison">本轮将结束；完整内容、维护和修改记录归入过往轮次，结束后不能恢复本轮。</p><ul>${affected.map(node => `<li class="core-note">${esc(node.name)}</li>`).join('')}</ul><label for="core-ended-date">实际违反日期</label><input id="core-ended-date" name="day" type="date" value="${TODAY}" min="${dayOf(affected[0].activatedAt)}" max="${TODAY}" required><label for="core-violation-note">情况（选填）</label><textarea id="core-violation-note" name="note" maxlength="20000"></textarea><p class="core-error" data-core-error role="alert"></p><div class="core-actions"><button type="submit" class="primary">确认结束本轮</button><button type="button" class="text" data-core-action="close-dialog">取消</button></div></form>`); }
    if (action === 'reflect' || action === 'reflect-archive') { const node = snapshotDraftNode(id); if (!node) return; showDialog('复盘', `<form class="core-form" data-core-form="reflect" data-id="${esc(id)}"><p class="core-note">${esc(node.name)}</p><label for="core-reflection">复盘内容</label><textarea id="core-reflection" name="note" maxlength="20000" required></textarea><p class="core-error" data-core-error role="alert"></p><div class="core-actions"><button type="submit" class="primary">保存</button><button type="button" class="text" data-core-action="close-dialog">取消</button></div></form>`); }
    if (action === 'export') void exportJSON();
    if (action === 'check-update') void checkAppUpdate(control);
    if (action === 'import') $('core-import-file').click();
    if (action === 'confirm-import') confirmImport();
    if (action === 'cancel-import') { ++importRequest; pendingImport = null; $('core-import-review').hidden = true; }
    if (action === 'retry-storage') reloadSaved();
    if (action === 'raw-export') { try { const raw = localStorage.getItem(R.storageKey); if (!raw) return; const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' })); const link = document.createElement('a'); link.href = url; link.download = 'policy-tree-original-record.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); } catch (error) { showError(error); } }
  });
  dialog.addEventListener('submit', inputEvent => {
    inputEvent.preventDefault(); const form = inputEvent.target, kind = form.dataset.coreForm; const data = new FormData(form);
    if (kind === 'candidate') { saveCandidate('ready'); return; }
    const result = commit((state, at) => {
      if (kind === 'activate') {
        if (usedToday(state)) fail('每天最多点亮一条，今天已经使用。');
        const trial = state.library.find(item => item.status === 'trial'); if (!trial || trial.trialDate !== TODAY) fail('请重新从候选库选择今天的尝试。');
        const choice = String(data.get('parent') || ''); if (!choice) fail('请明确选择父节点或顶层。'); const parent = choice === '__root__' ? null : state.nodes.find(item => item.id === choice); if (choice !== '__root__' && !parent) fail('父节点已结束，请重新选择。');
        const related = clone(trial.related || []).filter(value => value !== trial.direction);
        const node = { id: uid(), sourcePolicyId: trial.sourcePolicyId || (trial.sourceRoundId ? state.archived.find(item=>item.id===trial.sourceRoundId)?.sourcePolicyId || state.archived.find(item=>item.id===trial.sourceRoundId)?.legacyPolicy?.id || trial.sourceRoundId : trial.id), previousRoundId: trial.sourceRoundId || null, name: trial.name, rule: trial.rule, direction: trial.direction, related, parent: parent?.id || null, days: 1, activatedAt: at, confirmations: [{ day: TODAY, at, activation: true }], reflections: [], changes: [] };
        if (!state.nodes.length) { state.maintenance.armedOn = TODAY; state.maintenance.lastSubmittedOn = TODAY; state.maintenance.confirmedThrough = yesterday; }
        state.nodes.push(node); state.library = state.library.filter(item => item.id !== trial.id); state.maintenance.activationDates.push(TODAY); event(state, 'activated', node, at, { snapshot: clone(node) });
      }
      if (kind === 'edit-node') {
        const node = state.nodes.find(item => item.id === form.dataset.id); const rule = String(data.get('rule') || '').trim(), direction = String(data.get('direction') || '');
        if (!node || !rule || !names[direction]) fail('本轮已结束，或内容/方向未填写。');
        if (!editExpected || node.rule !== editExpected.rule || node.direction !== editExpected.direction || JSON.stringify(node.related || []) !== JSON.stringify(editExpected.related || [])) fail('内容已在其他页面修改，请先复制文字后重新打开。');
        const related = data.getAll('related').filter(value => names[value] && value !== direction);
        if (rule !== node.rule || direction !== node.direction || JSON.stringify(related) !== JSON.stringify(node.related || []) || node.directionUnassigned) {
          const change = { id: uid(), at, before: node.rule, after: rule, directionBefore: node.directionUnassigned ? null : node.direction, directionAfter: direction, relatedBefore: clone(node.related || []), relatedAfter: related };
          node.changes ||= []; node.changes.push(change); event(state, 'edited', node, at, { ...change, note: direction !== node.direction || node.directionUnassigned ? '更新成长方向' : '' }); node.rule = rule; node.direction = direction; node.related = related; delete node.directionUnassigned;
        }
      }
      if (kind === 'violate') return L.closeRounds(state, [form.dataset.id], { recordedAt: at, endedAt: String(data.get('day')), reason: '记录违反，本轮结束', type: 'violate', sourceId: form.dataset.id, note: String(data.get('note') || '').trim() });
      if (kind === 'reflect') { const node = [...state.nodes, ...state.archived].find(item => item.id === form.dataset.id); const note = String(data.get('note') || '').trim(); if (!node || !note) fail('请填写复盘内容。'); node.reflections ||= []; const item = { id: uid(), at, note }; node.reflections.push(item); event(state, 'reflection', node, at, { note }); }
      return state;
    });
    if (!result) { formError(store.error()?.message || '尚未保存。'); return; }
    dialog.close(); editExpected = null; renderAll(true); toast(kind === 'activate' ? '已点亮，当前计数 1' : kind === 'violate' ? '本轮已结束，历史已归档' : '已保存');
  });
  function addObservation(item) {
    return commit((state, at) => {
      if (!item.content.trim() || item.date > TODAY || !names[item.direction]) fail('请填写真实的观察内容和有效日期。');
      const entry = clone(item); entry.recordedAt = at;
      entry.links.forEach(link => { const ended = state.archived.find(node => node.id === link.id); if (ended && !link.archived) { link.archived = true; link.endedAt = ended.endedAt; link.recordedAt = ended.recordedAt; link.reason = ended.reason; } });
      state.observations.unshift(entry); return state;
    });
  }
  const notice = document.createElement('div'); notice.id = 'preview-save-error'; notice.hidden = true; notice.setAttribute('role', 'alert'); notice.style.cssText = 'background:#fff4ef;color:#8d3226;border-radius:14px;padding:15px 18px;margin-bottom:20px;font-size:13px;line-height:1.9';
  notice.innerHTML = '<span></span><div style="display:flex;gap:18px"><button type="button" class="text" data-core-action="retry-storage">重新读取</button><button type="button" class="text" data-core-action="raw-export">导出原始记录</button></div>';
  policyTreeWorkspace.querySelector('.preview-line').after(notice);
  const extraStyle = document.createElement('style'); extraStyle.textContent = '.core-related{border:0;padding:0;margin:15px 0}.core-related legend{color:var(--secondary);font-size:12px}.core-related label{display:inline-flex!important;align-items:center;gap:5px;margin-right:20px;font-size:13px}.core-related input{width:auto!important;margin:0!important}.core-history time{font-variant-numeric:tabular-nums}'; document.head.appendChild(extraStyle);
  window.PreviewSeats.init({ root: $('seat-view'), toast, now: clock, seats: [], onChange(nextSeats, beforeSeats) {
    return commit(state => { if (JSON.stringify(state.seats) !== JSON.stringify(beforeSeats)) fail('座位记录已在其他页面变化，请保留草稿并重新读取。'); state.seats = clone(nextSeats); return state; }, { replaceSeats: false });
  } });
  store = window.PreviewStore.create({ storage: { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) }, key: R.storageKey, codec: window.CvpMasterEnvelope?.localCodec, decodeLegacy: window.PreviewMigration.decode, canWrite: () => writerOwned, initial: createSeed, validate: state => B.validate(state), settle: (state,at)=>{const next=L.settle(state,at);return next.archived.some(item=>!state.archived.some(old=>old.id===item.id))?S.changed(next):next;}, now: clock });
  function reloadSaved() {
    refreshClock(); const result = !writerOwned ? store.peek() : store.load();
    readableState = result.ok || !!result.state;
    if (result.state) applyState(result.state, true, !loading);
    else { const empty = { date: TODAY, nodes: [], archived: [], observations: [], seats: [], library: [], treeHistory: [], closedRounds: [], maintenance: { confirmedThrough: '', lastSubmittedOn: null, activationDates: [] } }; applyState(empty, true, !loading); }
    if (!result.ok) showError(result.error); else clearError();
    const wasLoading=loading; loading = false; renderAll(true); if(wasLoading)renderSettings(); notifyStatus(); return result.ok;
  }
  // Policy and backup interactions attempt settlement
  // before reading or mutating the old active tree. Form state remains outside renders.
  policyTreeWorkspace.addEventListener('click', inputEvent => {
    const target = inputEvent.target.closest('button,summary'); if (!target || loading) return;
    const action = target.dataset.coreAction;
    if (['maintain', 'export', 'check-update', 'retry-storage', 'raw-export', 'close-dialog', 'confirm-import', 'cancel-import'].includes(action) || target.dataset.close) return;
    boundary();
  }, true);
  window.addEventListener('focus', () => { if(!writerOwned)requestWriter();else if(!loading)boundary(); });
  window.addEventListener('blur',()=>{if(releaseWriter)releaseWriter();});
  window.addEventListener('pageshow', () => { if(!writerOwned)requestWriter();else if(!loading)boundary(); });
  document.addEventListener('visibilitychange', () => { if(document.visibilityState==='hidden'){if(releaseWriter)releaseWriter();}else if(!writerOwned)requestWriter();else if(!loading)boundary(); });
  window.addEventListener('pagehide',()=>{if(releaseWriter)releaseWriter();});
  window.addEventListener('storage', inputEvent => { if (inputEvent.key === R.storageKey || inputEvent.key === null) reloadSaved(); });
  window.addEventListener('preview:clock-change', () => { if(!writerOwned)requestWriter();else boundary(); });
  window.setInterval(() => { if (!loading && R.day() !== TODAY) boundary(); }, 30000);
  window.PreviewCore = {
    snapshot: snapshotState, beforeInteraction: boundary, addObservation, error: () => issue,
    getStatusSummary, writerStatus, subscribe, validateImport, importData, exportData,
    retryStorage: () => reloadSaved(),
  };
  function requestWriter() {
    if(!canLock){writerOwned=false;retryReload();showError(new Error('当前环境无法安全锁定本机记录，现为只读。可以导出备份；请从原网址在支持的浏览器中打开。'));return;}
    if(writerOwned||writerPending)return;
    writerPending=true;
    navigator.locks.request(R.storageKey,{mode:'exclusive',ifAvailable:true},async lock=>{
      writerPending=false;
      if(!lock){retryReload();showError(new Error('另一个窗口正在使用这份记录，当前只读；离开那个窗口后在此重新读取。'));return;}
      writerOwned=true;
      reloadSaved();
      await new Promise(resolve=>{releaseWriter=()=>{writerOwned=false;releaseWriter=null;resolve();notifyStatus();};});
    }).catch(error=>{
      writerPending=false;writerOwned=false;
      if(error.name==='SecurityError'||error.name==='NotSupportedError'){canLock=false;retryReload();showError(new Error('当前环境不允许安全锁定本机记录，现为只读，原记录未覆盖。请导出备份，并从原网址在支持的浏览器中打开。'));}
      else showError(error);
    });
  }
  const retryReload = reloadSaved;
  reloadSaved = function(){if(!writerOwned&&!writerPending){requestWriter();return false;}return retryReload();};
  R.mountAuditTools(); requestWriter();
})();
