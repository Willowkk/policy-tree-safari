/* Pure lifecycle rules. UI/storage must commit the whole returned state atomically. */
(function () {
  'use strict';

  // Business-day maths lives in shared/clock.js so a second kit can reuse it
  // without depending on Policy Tree's ledger. Messages and error codes match.
  // Policy Tree's day is the noon-shifted logical day; naturalDay stays available
  // for the one place that must not shift (the upgrade-window check).
  const { ZONE, DAY_MS, calendar, businessDay, dayOf: naturalDay, shiftDay, dayDifference } = window.CvpClock;
  const dayOf = businessDay;
  function today(nowISO) { return businessDay(nowISO, ZONE); }
  function fail(code, message) { const error = new Error(message); error.code = code; throw error; }
  function copy(value) {
    try { return JSON.parse(JSON.stringify(value)); }
    catch (_) { fail('INVALID_STATE', '记录无法完整复制，尚未修改。'); }
  }
  function instant(value) {
    if (value == null || typeof value === 'boolean') fail('INVALID_DATE', '实际结算时间无效。');
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) fail('INVALID_DATE', '实际结算时间无效。');
    return date.toISOString();
  }
  /* A node's activation day is a persisted fact, not something to re-derive:
     every activation writes confirmations[0] = { day, activation: true }, and a
     record created under the old midnight rule must keep the day it was written
     with. Only records that never persisted one fall back to the natural day. */
  function nodeDay(node) {
    const activation = (node.confirmations || []).find(item => item && item.activation === true && item.day);
    if (activation) return calendar(activation.day);
    return naturalDay(node.activatedAt, node.legacyTimezone || ZONE);
  }
  function dateSet(node, cutoffDay) {
    const start = nodeDay(node);
    return [...new Set((node.confirmations || []).map(item => calendar(item.day)).filter(day => day >= start && (!cutoffDay || day <= cutoffDay)))].sort();
  }
  function confirmedDays(node, cutoffDay) {
    const dates = dateSet(node, cutoffDay);
    if (!dates.length) return 0;
    const first = node.legacyMaintenanceUnknown ? dates[0] : nodeDay(node);
    const known = new Set(dates);
    let count = 0;
    for (let day = first; known.has(day); day = shiftDay(day, 1)) count++;
    return count;
  }
  function stateCopy(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INVALID_STATE', '本机记录格式无效。');
    const state = copy(input);
    for (const key of ['nodes', 'archived', 'library', 'observations', 'treeHistory', 'seats', 'closedRounds']) {
      if (state[key] === undefined) state[key] = [];
      if (!Array.isArray(state[key])) fail('INVALID_STATE', '本机记录集合格式无效。');
    }
    if (new Set(state.nodes.map(node => node.id)).size !== state.nodes.length) fail('INVALID_STATE', '当前轮次 ID 重复。');
    if (!state.maintenance || typeof state.maintenance !== 'object' || Array.isArray(state.maintenance)) state.maintenance = {};
    const maintenance = state.maintenance;
    maintenance.confirmedThrough ??= '';
    maintenance.lastSubmittedOn ??= null;
    maintenance.activationDates ??= [];
    if (!Array.isArray(maintenance.activationDates)) fail('INVALID_STATE', '点亮日期索引无效。');
    if (maintenance.confirmedThrough) calendar(maintenance.confirmedThrough);
    for (const key of ['lastSubmittedOn', 'latestObservedDay', 'armedOn']) if (maintenance[key]) calendar(maintenance[key]);
    return state;
  }
  function observe(state, nowISO) {
    const at = instant(nowISO), day = today(at), maintenance = state.maintenance;
    let effective = day;
    for (const key of ['latestObservedDay', 'lastSubmittedOn', 'armedOn']) {
      const stored = maintenance[key];
      if (!stored || effective >= stored) continue;
      // One-time upgrade window: a record written before the noon rule can carry
      // tomorrow's date while the wall clock is still today. Clamp to the stored
      // day instead of reporting a reversed clock or archiving a round; at noon
      // the two agree again and this branch stops firing.
      if (key === 'latestObservedDay' && naturalDay(at) === stored && dayDifference(day, stored) === 1) {
        effective = stored;
        continue;
      }
      fail('CLOCK_REVERSED', '当前日期早于已保存的记录，已暂停操作，不能通过倒调时钟补签或恢复旧轮次。');
    }
    if (maintenance.latestObservedAt && Date.parse(at) < Date.parse(instant(maintenance.latestObservedAt))) fail('CLOCK_REVERSED', '当前时间早于上次保存时间，已暂停操作；记录保持原样。');
    if (maintenance.confirmedThrough && maintenance.confirmedThrough >= effective) fail('INVALID_MAINTENANCE', '维护确认日期不能晚于当前逻辑日，已停止写入。');
    maintenance.latestObservedDay = effective;
    maintenance.latestObservedAt = at;
    state.date = effective;
    return { at, day: effective };
  }
  function hash(value) {
    let a = 2166136261, b = 2246822507;
    for (let index = 0; index < value.length; index++) { a = Math.imul(a ^ value.charCodeAt(index), 16777619); b = Math.imul(b ^ value.charCodeAt(index), 3266489909); }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }
  function nextId(prefix, source, collection) {
    const base = prefix + hash(source);
    let result = base, suffix = 0;
    while (collection.some(item => item.id === result)) result = base + '-' + (++suffix);
    return result;
  }
  function closedIds(state) { return new Set([...state.archived, ...state.closedRounds].map(item => item.id)); }
  function recalculate(state, cutoffDay) {
    for (const node of state.nodes) node.days = confirmedDays(node, cutoffDay);
  }
  function expand(state, requested) {
    const ids = new Set(requested);
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of state.nodes) if (ids.has(node.parent) && !ids.has(node.id)) { ids.add(node.id); changed = true; }
    }
    return state.nodes.filter(node => ids.has(node.id));
  }
  function closeInternal(state, ids, options) {
    if (!options || typeof options !== 'object') fail('INVALID_OPERATION', '缺少本轮结束信息。');
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id)) fail('INVALID_OPERATION', '请选择需要结束的轮次。');
    const recordedAt = instant(options.recordedAt), recordedDay = today(recordedAt);
    const requestedEnd = dayOf(options.endedAt || recordedDay);
    const type = options.type || 'violate';
    const sourceId = options.sourceId || null;
    if (requestedEnd > recordedDay) fail('INVALID_DATE', '不能提前记录未来的结束日期。');
    const closed = closedIds(state);
    for (const id of ids) if (!state.nodes.some(node => node.id === id) && !closed.has(id)) fail('ROUND_NOT_FOUND', '这轮国策已不存在，请重新读取。');
    const affected = expand(state, ids);
    if (!affected.length) return state;
    if (affected.some(node => closed.has(node.id))) fail('ROUND_ALREADY_CLOSED', '已经结束的轮次不能重新成为生效节点。');
    const snapshots = [];
    for (const node of affected) {
      const start = nodeDay(node);
      if (start > recordedDay) fail('INVALID_DATE', '节点的点亮时间晚于当前日期，尚未结束或修改记录。');
      if (start > requestedEnd && type !== 'missed_maintenance') fail('INVALID_DATE', '结束日期早于受影响节点的点亮日，请分别处理这些轮次。');
      const endedAt = start > requestedEnd ? start : requestedEnd;
      const confirmations = node.confirmations || [];
      if (confirmations.some(item => item.day >= endedAt && (!item.activation || item.maintenanceAt))) fail('CONTRADICTORY_HISTORY', '该日期已确认维护成功，不能回填相矛盾的结束记录。');
      const dates = dateSet(node, endedAt);
      const days = confirmedDays(node, endedAt);
      const snapshot = {
        ...copy(node), archived: true, endedAt, recordedAt,
        reason: String(options.reason || '本轮结束'), type,
        returnKind: sourceId && node.id !== sourceId ? 'dependent' : 'direct',
        returnSourceId: sourceId, lastConfirmedDate: dates.at(-1) || '',
        days, confirmedMaintenanceDays: days, elapsedCalendarDays: dayDifference(start, endedAt) + 1,
      };
      if (options.missedSubmissionDate) snapshot.missedSubmissionDate = calendar(options.missedSubmissionDate);
      if (options.triggeredByMissingDate || type === 'missed_maintenance') snapshot.triggeredByMissingDate = calendar(options.triggeredByMissingDate || requestedEnd);
      snapshots.push(snapshot);
    }
    // Build complete immutable snapshots first. The caller persists this entire
    // resulting state in one write before presenting any success or tree removal.
    const removing = new Set(snapshots.map(node => node.id));
    state.archived.push(...snapshots);
    for (const node of snapshots) {
      state.closedRounds.push({
        id: node.id, endedAt: node.endedAt, recordedAt: node.recordedAt,
        reason: node.reason, type, ...(sourceId ? { sourceId } : {}),
        ...(node.missedSubmissionDate ? { missedSubmissionDate: node.missedSubmissionDate } : {}),
        ...(node.triggeredByMissingDate ? { triggeredByMissingDate: node.triggeredByMissingDate } : {}),
      });
      if (!state.library.some(item => item.sourceRoundId === node.id)) state.library.push({
        id: nextId('returned-', node.id, state.library), name: node.name, rule: node.rule,
        direction: node.direction, related: copy(node.related || []), status: 'returned',
        suggestedParentId: node.parent || null, sourceRoundId: node.id,
        sourcePolicyId: node.sourcePolicyId || node.legacyPolicy?.id || node.id,
      });
    }
    state.nodes = state.nodes.filter(node => !removing.has(node.id));
    const byId = new Map(snapshots.map(node => [node.id, node]));
    for (const observation of state.observations) for (const link of observation.links || []) {
      const ended = byId.get(link.id);
      if (ended && !link.archived) {
        // Keep exactly the content/version captured by the observation.
        link.archived = true; link.endedAt = ended.endedAt; link.recordedAt = recordedAt; link.reason = ended.reason;
      }
    }
    const source = affected.find(node => node.id === sourceId);
    state.treeHistory.push({
      id: nextId('closed-', type + '|' + snapshots.map(node => node.id).sort().join('|') + '|' + requestedEnd, state.treeHistory),
      type, at: recordedAt, day: requestedEnd,
      ...(source ? { policyId: source.id, policyName: source.name } : {}),
      note: String(options.note || ''), affectedIds: [...removing], snapshots: copy(snapshots),
      ...(options.missedSubmissionDate ? { missedSubmissionDate: options.missedSubmissionDate } : {}),
      ...(options.triggeredByMissingDate ? { triggeredByMissingDate: options.triggeredByMissingDate } : {}),
    });
    return state;
  }
  function closeRounds(input, ids, options) {
    const previousIds = new Set((input.archived || []).map(node => node.id));
    const state = settle(input, options?.recordedAt);
    if (state.archived.some(node => !previousIds.has(node.id) && node.type === 'missed_maintenance')) return state;
    return closeInternal(state, ids, options);
  }
  function settle(input, nowISO) {
    const state = stateCopy(input);
    const { at, day } = observe(state, nowISO);
    recalculate(state, day);
    const ended = closedIds(state);
    if (state.nodes.some(node => ended.has(node.id))) fail('ROUND_ALREADY_CLOSED', '当前树中包含已经结束的轮次，已停止写入。');
    if (!state.nodes.length) return state;
    const maintenance = state.maintenance;
    if (!maintenance.lastSubmittedOn && !maintenance.armedOn) {
      // Old snapshots do not prove an earlier agreement to the new daily rule.
      // Arm it from this open; no historical success or violation is invented.
      maintenance.armedOn = day;
      return state;
    }
    const anchor = [maintenance.lastSubmittedOn, maintenance.armedOn].filter(Boolean).sort().at(-1);
    if (dayDifference(anchor, day) <= 1) return state;
    const missedSubmissionDate = shiftDay(anchor, 1);
    const firstMissingDay = shiftDay(missedSubmissionDate, -1);
    closeInternal(state, state.nodes.map(node => node.id), {
      type: 'missed_maintenance', reason: '漏维护，本轮结束', endedAt: firstMissingDay,
      recordedAt: at, missedSubmissionDate, triggeredByMissingDate: firstMissingDay,
      note: '首次未确认维护日期：' + firstMissingDay + '；漏确认日：' + missedSubmissionDate,
    });
    maintenance.lastMissedSettlement = {
      recordedAt: at, firstMissingDay, missedSubmissionDate,
      roundIds: state.closedRounds.filter(item => item.recordedAt === at && item.type === 'missed_maintenance').map(item => item.id),
    };
    return state;
  }
  function maintain(input, nowISO) {
    const previousIds = new Set((input.archived || []).map(node => node.id));
    const state = settle(input, nowISO), day = today(nowISO), at = instant(nowISO);
    if (state.archived.some(node => !previousIds.has(node.id) && node.type === 'missed_maintenance')) return state;
    if (!state.nodes.length || state.maintenance.lastSubmittedOn === day) return state;
    const target = shiftDay(day, -1);
    // Today's maintenance window is always Shanghai's previous calendar day.
    // A legacy timezone labels old evidence; it cannot move an activation that
    // physically happened this morning into last night's eligible collection.
    const affected = state.nodes.filter(node => nodeDay(node) <= target);
    if (!affected.length) return state;
    for (const node of affected) {
      node.confirmations ||= [];
      const existing = node.confirmations.find(item => item.day === target);
      if (existing) {
        if (!existing.maintenanceAt && existing.activation) existing.maintenanceAt = at;
        continue;
      }
      const dates = dateSet(node, target), last = dates.at(-1);
      if (last && shiftDay(last, 1) !== target) fail('CONFIRMATION_GAP', '这轮存在缺失的维护日期，不能跨过缺口补签。');
      if (!last && !node.legacyMaintenanceUnknown && nodeDay(node) !== target) fail('CONFIRMATION_GAP', '这轮缺少早期维护记录，不能补造过去的成功。');
      node.confirmations.push({ day: target, at });
    }
    state.maintenance.confirmedThrough = target;
    state.maintenance.lastSubmittedOn = day;
    recalculate(state, day);
    state.treeHistory.push({
      id: nextId('maintained-', day, state.treeHistory), type: 'maintained',
      at, day: target, affectedIds: affected.map(node => node.id),
    });
    return state;
  }
  window.PreviewLedger = Object.freeze({ dayOf, today, shiftDay, confirmedDays, settle, maintain, closeRounds });
})();
