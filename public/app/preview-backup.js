(function () {
  'use strict';
  const MAX_BYTES = 20 * 1024 * 1024;
  const directions = new Set(['ability', 'vitality', 'presence']);
  const chains = new Set(['main', 'aux']);
  const seatRecordTypes = new Set(['completed', 'reservation_success', 'allowed', 'failed', 'edited', 'reserved', 'started']);
  const policyEventTypes = new Set(['created', 'edited', 'chosen', 'activated', 'violated', 'dependent_return', 'restored', 'reflection', 'imported']);
  const statuses = new Set(['draft', 'ready', 'trial', 'active', 'returned']);
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function fail(message) { throw new Error(message); }
  function copy(value) {
    try { return JSON.parse(JSON.stringify(value)); }
    catch (_) { fail('备份包含无法保存的数据。'); }
  }
  function object(value, label) {
    if (!isObject(value)) fail(`${label}格式无效。`);
    return value;
  }
  function array(value, label, max = 10000) {
    if (!Array.isArray(value) || value.length > max) fail(`${label}格式无效或数量超限。`);
    return value;
  }
  function text(value, label, max = 20000, empty = false) {
    if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) fail(`${label}必须是有效文本。`);
    return value;
  }
  function id(value, label = '记录 ID') { return text(value, label, 512); }
  function integer(value, label, min = 0) {
    if (!Number.isSafeInteger(value) || value < min || value > 1000000) fail(`${label}无效。`);
    return value;
  }
  function calendar(value, label = '日期', allowEmpty = false) {
    if (allowEmpty && value === '') return value;
    const date = text(value, label, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(`${label}格式应为 YYYY-MM-DD。`);
    const parsed = new Date(`${date}T12:00:00.000Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) fail(`${label}不存在。`);
    return date;
  }
  function timestamp(value, label = '记录时间') {
    const result = text(value, label, 64);
    // The HTML preview uses a visible local YYYY-MM-DD HH:mm label.
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(result)) {
      calendar(result.slice(0, 10), label);
      if (!/ (?:[01]\d|2[0-3]):[0-5]\d$/.test(result)) fail(`${label}无效。`);
      return result;
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(result)) calendar(result.slice(0, 10), label);
    if (!Number.isFinite(Date.parse(result))) fail(`${label}无效。`);
    return result;
  }
  function unique(items, label) {
    if (new Set(items.map(item => item.id)).size !== items.length) fail(`${label}的 ID 重复。`);
  }
  function direction(value) {
    if (!directions.has(value)) fail('成长方向无效。');
    return value;
  }
  function relation(value) {
    const result = array(value === undefined ? [] : value, '关联方向', 3).map(direction);
    return [...new Set(result)];
  }
  function change(raw) {
    object(raw, '修改记录');
    const result = copy(raw);
    result.at = timestamp(raw.at, '修改时间');
    if (raw.before !== undefined) result.before = text(raw.before, '修改前内容', 40200, true);
    if (raw.after !== undefined) result.after = text(raw.after, '修改后内容', 40200, true);
    if (raw.note !== undefined) result.note = text(raw.note, '修改备注', 20000, true);
    return result;
  }
  function shiftDay(value, offset) {
    const date = new Date(value + 'T12:00:00.000Z');
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }
  function businessDay(value, zone = 'Asia/Shanghai') {
    const raw = timestamp(value);
    if (/^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?$/.test(raw)) return calendar(raw.slice(0, 10));
    try { return calendar(dayAt(raw, zone)); } catch (_) { fail('记录的业务日期或时区无效。'); }
  }
  // Unmarked registration/settlement instants in released backups used the
  // midnight rule. New writes persist their *effective* day: it outlives the
  // one-morning clamp and remains unambiguous after export, reload and merge.
  function recordedDay(at, on, zone) {
    if (on === undefined) return businessDay(at, zone); // historical natural day
    const saved = calendar(on, '登记业务日');
    if (window.CvpClock.effectiveDay(at, saved) !== saved) fail('登记业务日与实际时刻不一致。');
    return saved;
  }
  function node(raw, archived = false, asOf = null) {
    object(raw, '国策节点');
    const result = copy(raw);
    result.id = id(raw.id, '节点 ID');
    result.name = text(raw.name, '节点名称', 160);
    result.rule = text(raw.rule, '节点规则');
    result.direction = direction(raw.direction);
    result.related = relation(raw.related);
    result.parent = raw.parent == null ? null : id(raw.parent, '父节点 ID');
    if (result.parent === result.id) fail('节点不能以自己作为父节点。');
    const shownDays = raw.days === undefined ? 0 : integer(raw.days, '已确认维护天数');
    if (raw.legacyDisplayedDays !== undefined) result.legacyDisplayedDays = integer(raw.legacyDisplayedDays, '旧版显示天数');
    if (raw.legacyMaintenanceUnknown !== undefined && typeof raw.legacyMaintenanceUnknown !== 'boolean') fail('旧版维护状态标记无效。');
    result.activatedAt = timestamp(raw.activatedAt, '点亮时间');
    const zone = raw.legacyTimezone || raw.timezone || 'Asia/Shanghai';
    const persistedActivation = Array.isArray(raw.confirmations)
      ? raw.confirmations.find(item => item && item.activation === true && typeof item.day === 'string')
      : null;
    const started = persistedActivation ? calendar(persistedActivation.day, '维护日期') : businessDay(result.activatedAt, zone);
    if (asOf && started > asOf) fail('点亮时间不能晚于备份日期。');
    result.changes = array(raw.changes === undefined ? [] : raw.changes, '修改记录', 10000).map(change);
    if (asOf && result.changes.some(item => recordedDay(item.at, item.registeredOn, zone) > asOf)) fail('修改记录不能来自未来。');
    if (raw.confirmations !== undefined) {
      result.confirmations = array(raw.confirmations, '维护确认', 100000).map(item => {
        object(item, '维护确认');
        const record = { ...copy(item), day: calendar(item.day, '维护日期'), at: timestamp(item.at, '维护登记时间') };
        if (item.activation !== undefined && typeof item.activation !== 'boolean') fail('点亮确认标记无效。');
        if (item.status !== undefined && item.status !== 'success' && item.status !== 'maintained') fail('维护确认状态无效。');
        const registered = recordedDay(record.at, item.registeredOn, zone);
        if (record.day < started || registered < record.day || (asOf && (record.day > asOf || registered > asOf))) fail('维护确认不能早于点亮、早于维护日期或晚于备份日期。');
        if (record.activation === true && (record.day !== started || registered !== started)) fail('点亮确认只能记录本轮点亮当天。');
        if (!record.activation && registered > shiftDay(record.day, 1)) fail('维护记录不能补签已经漏过的日期。');
        if (item.maintenanceAt !== undefined) {
          record.maintenanceAt = timestamp(item.maintenanceAt, '维护登记时间');
          const confirmedOn = recordedDay(record.maintenanceAt, item.maintenanceOn, zone);
          if (confirmedOn !== shiftDay(record.day, 1) || (asOf && confirmedOn > asOf)) fail('维护登记的日期无效。');
        }
        if (item.alsoRecordedAt !== undefined) record.alsoRecordedAt = array(item.alsoRecordedAt, '其他确认时间', 100).map(value => { const at = timestamp(value); const day = recordedDay(at, item.alsoRecordedOn?.[at], zone); if (day < record.day || day > shiftDay(record.day, 1) || (asOf && day > asOf)) fail('其他维护确认时间无效。'); return at; });
        return record;
      }).sort((a, b) => a.day.localeCompare(b.day));
      if (new Set(result.confirmations.map(item => item.day)).size !== result.confirmations.length) fail('同一轮的维护日期重复。');
      for (let index = 1; index < result.confirmations.length; index++) {
        if (result.confirmations[index].day !== shiftDay(result.confirmations[index - 1].day, 1)) fail('同一轮的维护确认存在缺日，不能累计跨过中断。');
      }
      if (result.confirmations.length && !raw.legacyMaintenanceUnknown && result.confirmations[0].day !== started) fail('本轮维护缺少点亮日起的连续确认依据。');
    } else result.confirmations = [];
    if (!result.confirmations.length) {
      result.legacyDisplayedDays = raw.legacyDisplayedDays === undefined ? shownDays : result.legacyDisplayedDays;
      result.legacyMaintenanceUnknown = true;
    }
    result.days = result.confirmations.length;
    result.confirmedMaintenanceDays = result.days;
    if (shownDays !== result.days && raw.legacyDisplayedDays === undefined) result.legacyDisplayedDays = shownDays;
    if (raw.reflections !== undefined) result.reflections = array(raw.reflections, '节点复盘', 10000).map(item => {
      object(item, '节点复盘');
      const record = { ...copy(item), at: timestamp(item.at, '复盘时间'), note: text(item.note, '复盘内容') };
      if (asOf && recordedDay(record.at, record.registeredOn, zone) > asOf) fail('复盘记录不能来自未来。');
      return record;
    });
    if (raw.sourcePolicyId !== undefined) result.sourcePolicyId = id(raw.sourcePolicyId, '来源国策 ID');
    if (archived || raw.archived === true) {
      result.archived = true;
      result.endedAt = timestamp(raw.endedAt, '本轮结束时间');
      result.reason = text(raw.reason, '结束原因');
      const ended = businessDay(result.endedAt, zone);
      if (ended < started || (asOf && ended > asOf)) fail('本轮结束日期不能早于点亮或晚于备份日期。');
      if (result.confirmations.some(item => item.day > ended || (item.day === ended && (!item.activation || item.maintenanceAt)))) fail('结束日期与已经确认成功的维护相矛盾。');
      if (raw.recordedAt !== undefined) {
        result.recordedAt = timestamp(raw.recordedAt, '实际结算时间');
        const recorded = recordedDay(result.recordedAt, result.recordedOn, zone);
        if (recorded < ended || (asOf && recorded > asOf)) fail('实际结算时间不能早于中断或晚于备份日期。');
        if (result.changes.some(item => Date.parse(item.at) > Date.parse(result.recordedAt))) fail('已结束轮次不能在实际结算后修改原规则历史。');
      } else result.legacyRecordedAtUnknown = true;
      if (raw.lastConfirmedDate !== undefined && raw.lastConfirmedDate !== null && raw.lastConfirmedDate !== '') result.lastConfirmedDate = calendar(raw.lastConfirmedDate, '最近确认日期');
      if (raw.missedSubmissionDate !== undefined) result.missedSubmissionDate = calendar(raw.missedSubmissionDate, '漏维护提交日期');
      if (raw.triggeredByMissingDate !== undefined) result.triggeredByMissingDate = calendar(raw.triggeredByMissingDate, '全树中断日期');
      if (raw.elapsedCalendarDays !== undefined) result.elapsedCalendarDays = integer(raw.elapsedCalendarDays, '本轮经过日数');
    } else if (raw.archived !== undefined && raw.archived !== false) fail('当前节点的归档状态无效。');
    return result;
  }
  function libraryItem(raw) {
    object(raw, '候选国策');
    const result = copy(raw);
    result.id = id(raw.id, '候选 ID');
    const status = raw.status === undefined ? 'ready' : raw.status;
    if (!['draft', 'ready', 'trial', 'returned'].includes(status)) fail('候选国策状态无效。');
    result.status = status;
    result.name = text(raw.name, '候选名称', 160, status === 'draft');
    result.rule = text(raw.rule, '候选规则', 20000, status === 'draft');
    result.direction = direction(raw.direction);
    result.related = relation(raw.related);
    if (raw.trialDate !== undefined) result.trialDate = calendar(raw.trialDate, '尝试日期');
    return result;
  }
  function graph(nodes, archived) {
    const ids = new Set(nodes.map(item => item.id));
    const archivedIds = new Set(archived.map(item => item.id));
    const allIds = new Set([...ids, ...archivedIds]);
    for (const current of nodes) {
      if (archivedIds.has(current.id)) fail('同一轮节点不能同时存在于当前树和过往轮次。');
      if (current.parent && !ids.has(current.parent)) fail('当前树存在缺失或已结束的父节点，无法合并。');
      const seen = new Set([current.id]);
      let parent = current.parent;
      while (parent) {
        if (seen.has(parent)) fail('树节点的父子关系不能成环。');
        seen.add(parent);
        parent = nodes.find(item => item.id === parent)?.parent;
      }
    }
    // An archived snapshot may reference another round that was not yet archived.
    // Retain that historical reference rather than rewriting the old tree.
    for (const current of archived) {
      if (current.parent && !allIds.has(current.parent) && !current.legacyPolicy) fail('归档树存在缺失的父节点。');
      const seen = new Set([current.id]);
      let parent = current.parent;
      while (parent) {
        if (seen.has(parent)) fail('归档节点的父子关系不能成环。');
        seen.add(parent);
        parent = archived.find(item => item.id === parent)?.parent;
      }
    }
  }
  function seat(raw, asOf = null) {
    object(raw, '神圣座位');
    object(raw.main, '主链'); object(raw.aux, '预约链');
    const result = copy(raw);
    result.id = id(raw.id, '座位 ID');
    result.name = text(raw.name, '座位名称', 100);
    result.rule = text(raw.rule, '座位规则');
    result.task = text(raw.task === undefined ? '' : raw.task, '座位任务', 20000, true);
    for (const name of chains) result[name] = { count: integer(raw[name].count, '成功次数'), generation: integer(raw[name].generation, '链代次', 1) };
    result.cases = array(raw.cases, '座位判例', 2000).map(item => {
      object(item, '座位判例');
      if (!chains.has(item.chain)) fail('判例所属链无效。');
      const generation = integer(item.generation, '判例代次', 1);
      if (generation > result[item.chain].generation) fail('判例不能属于未来的链。');
      return { ...copy(item), id: id(item.id), at: timestamp(item.at), chain: item.chain, generation, condition: text(item.condition, '判例条件') };
    });
    result.records = array(raw.records, '座位记录', 10000).map(item => {
      object(item, '座位记录');
      if (!chains.has(item.chain) || !seatRecordTypes.has(item.type)) fail('座位记录类型或所属链无效。');
      const generation = integer(item.generation, '记录代次', 1);
      if (generation > result[item.chain].generation) fail('座位记录不能属于未来的链。');
      const record = { ...copy(item), id: id(item.id), at: timestamp(item.at), type: item.type, chain: item.chain, generation, task: text(item.task === undefined ? '' : item.task, '任务内容', 20000, true), note: text(item.note === undefined ? '' : item.note, '记录内容', 20000, true) };
      if (item.before !== undefined) record.before = text(item.before, '修改前内容', 40200, true);
      if (item.after !== undefined) record.after = text(item.after, '修改后内容', 40200, true);
      if (item.oldCount !== undefined) record.oldCount = integer(item.oldCount, '断链前次数');
      return record;
    });
    unique(result.cases, '判例'); unique(result.records, '座位记录');
    if (asOf && [...result.cases, ...result.records].some(item => businessDay(item.at) > asOf)) fail('座位历史不能晚于备份日期。');
    if (raw.legacySeatBaseline !== undefined) {
      object(raw.legacySeatBaseline, '旧座位计数依据'); result.legacySeatBaseline = {};
      for (const name of chains) {
        const prior = object(raw.legacySeatBaseline[name], '旧座位链依据');
        const generation = integer(prior.generation, '旧链代次', 1);
        if (generation > result[name].generation) fail('旧计数依据不能属于未来代次。');
        result.legacySeatBaseline[name] = { ...copy(prior), generation, count: integer(prior.count, '旧成功次数') };
      }
    }
    for (const name of chains) {
      const baseline = result.legacySeatBaseline?.[name] || { generation: 1, count: 0 };
      const relevant = result.records.filter(item => item.chain === name);
      if (relevant.some(item => (item.type === 'completed' && name !== 'main') || (item.type === 'reservation_success' && name !== 'aux'))) fail('完成记录与主链或预约链不一致。');
      const successes = generation => relevant.filter(item => item.generation === generation && (item.type === 'completed' || item.type === 'reservation_success'));
      const failed = new Map();
      for (const record of relevant.filter(item => item.type === 'failed')) {
        if (record.generation >= result[name].generation || failed.has(record.generation)) fail('断链代次重复或当前链尚未开启下一代。');
        if (!record.note.trim()) fail('断链记录缺少违规情况。');
        if (record.oldCount === undefined && record.generation >= baseline.generation) fail('断链记录缺少当时成功次数。');
        const count = successes(record.generation).length + (record.generation === baseline.generation ? baseline.count : 0);
        if (record.oldCount !== undefined && (record.generation >= baseline.generation ? record.oldCount !== count : record.oldCount < successes(record.generation).length)) fail('断链前次数与保留的成功记录不一致。');
        if (successes(record.generation).some(item => Date.parse(item.at) > Date.parse(record.at))) fail('已断开的链不能在断链后新增成功记录。');
        if (result.cases.some(item => item.chain === name && item.generation === record.generation && item.condition.trim() === record.note.trim())) fail('允许判例与同一代的违规记录相矛盾。');
        failed.set(record.generation, record);
      }
      for (let generation = baseline.generation; generation < result[name].generation; generation++) if (!failed.has(generation)) fail('链代次缺少对应的断链历史。');
      const expected = successes(result[name].generation).length + (result[name].generation === baseline.generation ? baseline.count : 0);
      if (result[name].count !== expected) fail('成功次数与当前代的完成记录不一致。');
      for (const precedent of result.cases.filter(item => item.chain === name)) {
        const proof = relevant.some(item => item.type === 'allowed' && item.generation === precedent.generation && item.note.trim() === precedent.condition.trim());
        if (!proof && !(result.legacySeatBaseline && precedent.legacyPrecedent === true && precedent.generation <= baseline.generation)) fail('判例缺少相应的允许记录。');
      }
      for (const record of relevant.filter(item => item.type === 'allowed')) if (!record.note.trim() || !result.cases.some(item => item.chain === name && item.generation === record.generation && item.condition.trim() === record.note.trim())) fail('允许记录缺少对应判例。');
    }
    return result;
  }
  function legacySeats(raw) {
    return array(raw === undefined ? [] : raw, '神圣座位', 100).map(value => {
      object(value, '神圣座位'); const item = copy(value);
      if (!item.legacySeatBaseline) {
        item.legacySeatBaseline = {};
        for (const name of chains) {
          const head = object(item[name], '旧链');
          const known = array(item.records, '旧座位记录', 10000).filter(record => isObject(record) && record.chain === name && record.generation === head.generation && (record.type === 'completed' || record.type === 'reservation_success')).length;
          const count = integer(head.count, '旧链成功次数') - known;
          if (count < 0) fail('旧座位成功次数少于已保存的完成记录。');
          item.legacySeatBaseline[name] = { generation: integer(head.generation, '旧链代次', 1), count };
        }
        item.cases = array(item.cases, '旧判例', 2000).map(precedent => {
          object(precedent, '旧判例');
          const proof = item.records.some(record => record.type === 'allowed' && record.chain === precedent.chain && record.generation === precedent.generation && String(record.note).trim() === String(precedent.condition).trim());
          return proof ? precedent : { ...precedent, legacyPrecedent: true };
        });
      }
      return item;
    });
  }
  function observation(raw, asOf = null) {
    object(raw, '成长观察');
    const result = copy(raw);
    result.id = id(raw.id, '观察 ID');
    result.direction = direction(raw.direction);
    result.date = calendar(raw.date, '观察日期');
    if (asOf && result.date > asOf) fail('观察日期不能晚于备份日期。');
    result.content = text(raw.content, '观察内容', 10000);
    result.comparison = text(raw.comparison === undefined ? '' : raw.comparison, '对比内容', 10000, true);
    result.links = array(raw.links === undefined ? [] : raw.links, '关联国策', 100).map(item => node(item, isObject(item) && item.archived === true, asOf));
    unique(result.links, '关联国策快照');
    result.thread = id(raw.thread, '观察过程 ID');
    if (raw.previousId !== undefined) result.previousId = id(raw.previousId, '前一条观察 ID');
    return result;
  }
  function historyItem(raw, asOf = null) {
    object(raw, '国策历史');
    const result = copy(raw);
    result.id = id(raw.id, '历史 ID');
    result.at = timestamp(raw.at, '历史时间');
    if (asOf && recordedDay(result.at, result.registeredOn, raw.legacyTimezone || raw.timezone) > asOf) fail('历史记录时间不能晚于备份日期。');
    result.type = text(raw.type, '历史类型', 80);
    if (raw.note !== undefined) result.note = text(raw.note, '历史内容', 20000, true);
    if (raw.day !== undefined) result.day = calendar(raw.day, '历史日期');
    if (raw.policyId !== undefined) result.policyId = id(raw.policyId, '历史节点 ID');
    if (raw.policyName !== undefined) result.policyName = text(raw.policyName, '历史节点名称', 160, true);
    if (raw.before !== undefined) result.before = text(raw.before, '历史修改前内容', 40200, true);
    if (raw.after !== undefined) result.after = text(raw.after, '历史修改后内容', 40200, true);
    if (raw.affectedIds !== undefined) result.affectedIds = array(raw.affectedIds, '受影响节点', 10000).map(value => id(value, '受影响节点 ID'));
    if (raw.snapshots !== undefined) result.snapshots = array(raw.snapshots, '历史节点快照', 10000).map(item => node(item, isObject(item) && item.archived === true, asOf));
    if (raw.snapshot !== undefined) result.snapshot = node(raw.snapshot, isObject(raw.snapshot) && raw.snapshot.archived === true, asOf);
    return result;
  }
  function closure(raw, asOf) {
    object(raw, '结束标记');
    const result = { ...copy(raw), id: id(raw.id, '结束轮次 ID'), endedAt: timestamp(raw.endedAt, '本轮结束日期'), reason: text(raw.reason, '结束原因'), type: text(raw.type || 'legacy_ended', '结束类型', 80) };
    const ended = businessDay(result.endedAt);
    if (asOf && ended > asOf) fail('结束标记不能来自未来。');
    if (raw.recordedAt !== undefined) {
      result.recordedAt = timestamp(raw.recordedAt, '实际结算时间');
      const recorded = recordedDay(result.recordedAt, result.recordedOn);
      if (recorded < ended || (asOf && recorded > asOf)) fail('结束标记的实际结算时间无效。');
    } else result.legacyRecordedAtUnknown = true;
    for (const key of ['missedSubmissionDate', 'triggeredByMissingDate']) if (raw[key] !== undefined) result[key] = calendar(raw[key], key);
    if (raw.sourceId !== undefined && raw.sourceId !== null) result.sourceId = id(raw.sourceId);
    return result;
  }
  function endingConflicts(left, right) {
    for (const key of ['endedAt', 'recordedAt', 'reason', 'type', 'missedSubmissionDate', 'triggeredByMissingDate', 'sourceId']) {
      if (left[key] === undefined || right[key] === undefined || (key === 'type' && [left[key], right[key]].includes('legacy_ended'))) continue;
      if (key === 'endedAt' ? businessDay(left[key]) !== businessDay(right[key]) : key === 'recordedAt' ? Date.parse(left[key]) !== Date.parse(right[key]) : left[key] !== right[key]) return true;
    }
    return false;
  }
  function archiveFact(value) {
    return { id: value.id, endedAt: value.endedAt, reason: value.reason, type: value.type || 'legacy_ended', ...(value.recordedAt !== undefined ? { recordedAt: value.recordedAt, ...(value.recordedOn ? { recordedOn: value.recordedOn } : {}) } : {}), ...(value.missedSubmissionDate ? { missedSubmissionDate: value.missedSubmissionDate } : {}), ...(value.triggeredByMissingDate ? { triggeredByMissingDate: value.triggeredByMissingDate } : {}), ...(value.returnSourceId ? { sourceId: value.returnSourceId } : {}) };
  }
  function normalize(raw) {
    object(raw, '备份');
    const asOf = calendar(raw.date, '备份日期');
    const extra = copy(raw);
    delete extra.format; delete extra.version; delete extra.example;
    const result = {
      ...extra,
      date: asOf,
      nodes: array(raw.nodes, '当前树', 10000).map(item => {
        if (isObject(item) && item.archived === true) fail('已结束的轮次不能放回当前树。');
        return node(item, false, asOf);
      }),
      archived: array(raw.archived, '过往轮次', 10000).map(item => node(item, true, asOf)),
      observations: array(raw.observations, '成长观察', 20000).map(item => observation(item, asOf)),
      seats: array(raw.seats === undefined ? [] : raw.seats, '神圣座位', 100).map(item => seat(item, asOf)),
      library: array(raw.library === undefined ? [] : raw.library, '候选库', 10000).map(libraryItem),
      treeHistory: array(raw.treeHistory === undefined ? [] : raw.treeHistory, '国策历史', 50000).map(item => historyItem(item, asOf)),
      closedRounds: array(raw.closedRounds === undefined ? [] : raw.closedRounds, '结束轮次标记', 100000).map(item => closure(item, asOf)),
      maintenance: { confirmedThrough: '', lastSubmittedOn: null, activationDates: [] },
    };
    for (const key of ['nodes', 'archived', 'observations', 'seats', 'library', 'treeHistory', 'closedRounds']) unique(result[key], key);
    if (result.library.filter(item => item.status === 'trial').length > 1) fail('同一时间只能有一条正在尝试的国策。');
    for (const archived of result.archived) {
      const marker = result.closedRounds.find(item => item.id === archived.id);
      const fact = archiveFact(archived);
      if (marker && endingConflicts(marker, fact)) fail('结束标记与归档的结算事实相矛盾。');
      if (!marker) result.closedRounds.push(closure(fact, asOf));
    }
    const closed = new Set(result.closedRounds.map(item => item.id));
    if (result.nodes.some(item => closed.has(item.id))) fail('已经结束的轮次不能重新成为当前节点。');
    graph(result.nodes, result.archived);
    const archivedIds = new Set(result.archived.map(item => item.id));
    const observationsById = new Map(result.observations.map(item => [item.id, item]));
    for (const item of result.observations) {
      if (item.links.some(link => link.archived && !archivedIds.has(link.id))) fail('成长观察引用已结束轮次，但对应归档缺失，无法完整恢复。');
      const seen = new Set([item.id]);
      let previousId = item.previousId;
      while (previousId) {
        const previous = observationsById.get(previousId);
        if (!previous || previous.thread !== item.thread || previous.direction !== item.direction) fail('后续观察的关联过程或成长方向不完整，无法导入。');
        if (seen.has(previousId)) fail('后续观察不能形成循环。');
        if (previous.date > item.date) fail('后续观察日期不能早于前一条观察。');
        seen.add(previousId); previousId = previous.previousId;
      }
    }
    for (const item of result.treeHistory) {
      const endedSnapshots = [...(item.snapshots || []), ...(item.snapshot ? [item.snapshot] : [])].filter(value => value.archived);
      if (endedSnapshots.some(value => !archivedIds.has(value.id))) fail('历史包含结束快照，但对应归档缺失。');
    }
    if (raw.maintenance !== undefined) {
      const source = object(raw.maintenance, '维护状态');
      result.maintenance = copy(source);
      result.maintenance.confirmedThrough = calendar(source.confirmedThrough === undefined ? '' : source.confirmedThrough, '最近确认日期', true);
      result.maintenance.lastSubmittedOn = source.lastSubmittedOn == null ? null : calendar(source.lastSubmittedOn, '最近提交日期');
      result.maintenance.activationDates = array(source.activationDates === undefined ? [] : source.activationDates, '点亮日期', 100000).map(value => calendar(value, '点亮日期'));
      result.maintenance.activationDates = [...new Set(result.maintenance.activationDates)];
      const confirmed = result.maintenance.confirmedThrough, submitted = result.maintenance.lastSubmittedOn;
      if (confirmed && (!submitted || confirmed !== shiftDay(submitted, -1))) fail('维护确认日期与提交日期不一致。');
      if ((confirmed && confirmed > asOf) || (submitted && submitted > asOf)) fail('维护进度不能晚于备份日期。');
      for (const key of ['armedOn', 'latestObservedDay']) if (source[key] !== undefined) {
        result.maintenance[key] = calendar(source[key], key);
        if (source[key] > asOf) fail('维护检查日期不能晚于备份日期。');
      }
      if (source.latestObservedAt !== undefined) {
        result.maintenance.latestObservedAt = timestamp(source.latestObservedAt, '最近检查时刻');
        const observed = businessDay(source.latestObservedAt);
        const logical = window.CvpClock.businessDay(source.latestObservedAt);
        // This instant is written under the noon rule, so its own day bound is
        // the logical day; the natural day only serves older records.
        if (logical > asOf && observed > asOf) fail('最近检查时刻晚于备份日期。');
        if (source.latestObservedDay && observed !== source.latestObservedDay && logical !== source.latestObservedDay) {
          fail('最近检查时刻与业务日期不一致。');
        }
      }
      if (source.lastMissedSettlement !== undefined) {
        const missed = object(source.lastMissedSettlement, '漏维护结算');
        result.maintenance.lastMissedSettlement = { ...copy(missed), recordedAt: timestamp(missed.recordedAt, '漏维护结算时间'), firstMissingDay: calendar(missed.firstMissingDay, '首次中断日期'), missedSubmissionDate: calendar(missed.missedSubmissionDate, '漏确认日期'), roundIds: array(missed.roundIds, '结束轮次', 10000).map(value => id(value)) };
        if (recordedDay(missed.recordedAt, missed.recordedOn) > asOf || missed.firstMissingDay >= missed.missedSubmissionDate || missed.missedSubmissionDate > recordedDay(missed.recordedAt, missed.recordedOn) || result.maintenance.lastMissedSettlement.roundIds.some(value => !closed.has(value))) fail('漏维护结算信息不一致。');
      }
    }
    result.maintenance.activationDates = [...new Set([...result.maintenance.activationDates, ...activationEvidence(result)])].sort();
    if (result.maintenance.activationDates.length > 100000) fail('点亮日期索引数量超限。');
    if (result.maintenance.activationDates.some(day => day > asOf)) fail('点亮日期索引包含未来日期。');
    if (raw.importNotice !== undefined) result.importNotice = text(raw.importNotice, '导入说明', 4000, true);
    const historicalNodes = [...result.nodes, ...result.archived, ...result.observations.flatMap(item => item.links), ...result.treeHistory.flatMap(item => [...(item.snapshots || []), ...(item.snapshot ? [item.snapshot] : [])])];
    if (historicalNodes.some(item => item.legacyMaintenanceUnknown && item.legacyDisplayedDays !== undefined)) {
      const notice = '缺少逐日维护记录的旧节点，原显示天数已保留为旧版资料；已确认天数仅按可查的确认记录计数，缺失历史不计入成功，不补造记录。';
      if (!result.importNotice?.includes(notice)) result.importNotice = [result.importNotice, notice].filter(Boolean).join('\n');
    }
    return result;
  }
  function dayAt(value, zone) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
    return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
  }
  function activationEvidence(state) {
    const knownNodes = [...state.nodes, ...state.archived];
    const defaultZone = state.maintenance.timezone || state.timezone || state.legacySource?.settings?.timezone || 'Asia/Shanghai';
    const evidence = knownNodes.map(item => item.confirmations.find(record => record.activation)?.day || businessDay(item.activatedAt, item.legacyTimezone || item.timezone || defaultZone));
    for (const event of state.treeHistory.filter(item => item.type === 'activated')) {
      if (event.day !== undefined) evidence.push(calendar(event.day, '历史点亮日期'));
      else {
        const node = knownNodes.find(item => item.id === event.policyId);
        evidence.push(businessDay(event.at, event.legacyTimezone || event.timezone || node?.legacyTimezone || node?.timezone || defaultZone));
      }
    }
    return evidence;
  }
  function migrateFormal(input) {
    const state = object(input, '旧版正式数据');
    if (state.schemaVersion !== 1) fail('此正式版备份格式暂不支持。');
    const settings = object(state.settings, '旧版设置');
    if (!['zh', 'en'].includes(settings.locale) || typeof settings.inventoryReminders !== 'boolean') fail('旧版设置格式无效。');
    array(state.appliedOperationIds, '旧版操作 ID', 100000).forEach(value => id(value, '旧版操作 ID'));
    const zone = text(settings.timezone, '日期时区', 100);
    try { dayAt('2026-10-26T12:00:00Z', zone); } catch (_) { fail('旧版备份的日期时区无效。'); }
    const policies = array(state.policies, '旧版国策', 10000).map(raw => {
      object(raw, '旧版国策');
      if (!statuses.has(raw.status)) fail('旧版国策状态无效。');
      id(raw.id); text(raw.name, '国策名称', 160, raw.status === 'draft'); text(raw.rule, '国策规则', 20000, raw.status === 'draft');
      timestamp(raw.updatedAt, '旧版保存时间');
      if (raw.parentId != null) id(raw.parentId, '父节点 ID');
      if (raw.activatedAt !== undefined) timestamp(raw.activatedAt, '旧版点亮时间');
      return copy(raw);
    });
    unique(policies, '旧版国策');
    if (policies.filter(policy => policy.status === 'trial').length > 1) fail('旧版备份同时存在多个尝试，无法导入。');
    const events = array(state.events, '旧版事件', 50000).map(raw => {
      object(raw, '旧版事件');
      if (!policyEventTypes.has(raw.type)) fail('旧版事件类型无效。');
      id(raw.id); id(raw.operationId); id(raw.policyId); text(raw.policyName, '历史国策名称', 160, true); timestamp(raw.at);
      text(raw.note, '历史内容', 20000, true);
      if (raw.before !== undefined) text(raw.before, '修改前内容', 20000, true);
      if (raw.after !== undefined) text(raw.after, '修改后内容', 20000, true);
      return copy(raw);
    });
    unique(events, '旧版事件');
    const activationDates = [];
    for (const event of events.filter(item => item.type === 'activated')) {
      const day = dayAt(event.at, zone);
      if (event.day !== day || activationDates.includes(day)) fail('旧版备份的点亮日期或每日额度不一致。');
      activationDates.push(day);
    }
    const allIds = new Set(policies.map(item => item.id));
    for (const policy of policies) {
      const seen = new Set([policy.id]); let parent = policy.parentId;
      while (parent) {
        if (!allIds.has(parent) || seen.has(parent)) fail('旧版树关系不完整或存在循环。');
        seen.add(parent); parent = policies.find(item => item.id === parent).parentId;
      }
      if (policy.status === 'active' && policy.parentId && policies.find(item => item.id === policy.parentId)?.status !== 'active') fail('旧版生效节点的父节点已经结束。');
      if (policy.status === 'active' && !events.some(event => event.type === 'activated' && event.policyId === policy.id && event.at === policy.activatedAt)) fail('旧版生效节点缺少点亮历史。');
    }
    const dates = [...events.map(item => item.at), ...policies.map(item => item.updatedAt), ...(state.seats || []).flatMap(item => [...(item.records || []), ...(item.cases || [])].map(record => record.at))].sort((a, b) => Date.parse(b) - Date.parse(a));
    const date = dates.length ? dayAt(dates[0], zone) : '2026-10-26';
    const result = { date, nodes: [], archived: [], observations: [], seats: legacySeats(state.seats), library: [], treeHistory: events, maintenance: { confirmedThrough: '', lastSubmittedOn: null, activationDates }, legacySource: copy(state), importNotice: '旧版国策、座位和完整历史已保留。成长方向待确认；旧版没有逐日维护证据，已确认天数显示为 0，不补造过去的成功或正文快照。' };
    for (const policy of policies) {
      const changes = events.filter(item => item.policyId === policy.id && item.type === 'edited').map(copy);
      const reflections = events.filter(item => item.policyId === policy.id && item.type === 'reflection').map(copy);
      const base = { ...copy(policy), reflections, id: policy.id, name: policy.name, rule: policy.rule, direction: directions.has(policy.direction) ? policy.direction : 'ability', related: relation(policy.related), parent: policy.parentId ?? null, days: 0, changes, legacyPolicy: copy(policy), legacyTimezone: zone, legacyMaintenanceUnknown: true, directionUnassigned: !directions.has(policy.direction) };
      if (policy.status === 'active') result.nodes.push({ ...base, activatedAt: policy.activatedAt });
      else if (policy.status === 'returned') {
        const endings = events.filter(item => item.policyId === policy.id && ['violated', 'dependent_return'].includes(item.type)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
        const activation = policy.activatedAt ?? events.filter(item => item.policyId === policy.id && item.type === 'activated').sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]?.at;
        if (activation) result.archived.push({ ...base, activatedAt: activation, archived: true, endedAt: endings[0]?.at ?? policy.updatedAt, reason: endings[0]?.note || '旧版已退回；实际中断日期和维护天数未记录', legacyEndDateUnknown: true });
        else result.library.push({ ...base, status: 'returned', legacyActivationUnknown: true });
      } else result.library.push({ ...base, status: policy.status });
    }
    return normalize(result);
  }
  function size(content) {
    if (new TextEncoder().encode(content).byteLength > MAX_BYTES) fail('JSON 备份需小于 20 MiB。');
  }
  function parse(content) {
    if (typeof content !== 'string') fail('请选择 JSON 文本文件。');
    size(content);
    let raw;
    try { raw = JSON.parse(content); } catch (_) { fail('JSON 无法解析，请选择完整的备份文件。'); }
    object(raw, 'JSON 备份');
    if (raw.format === 'policy-tree-backup' && raw.version === 3) return normalize(raw.state || raw);
    if (raw.format === 'policy-tree-growth-preview') {
      if (![1, 2].includes(raw.version)) fail('此成长预览备份版本暂不支持。');
      if (raw.version === 1 && raw.seats !== undefined) raw.seats = legacySeats(raw.seats);
      return normalize(raw);
    }
    if (raw.schemaVersion === 1) return migrateFormal(raw);
    if (['policy-tree-backup', 'policy-tree-local'].includes(raw.format) && isObject(raw.state)) return migrateFormal(raw.state);
    // Some earlier cloud exports used { state, pending }; import saved state only.
    if (isObject(raw.state) && raw.state.schemaVersion === 1) return migrateFormal(raw.state);
    fail('这不是受支持的国策树 JSON 备份。');
  }
  function serialize(state) {
    const value = normalize(state);
    const content = JSON.stringify({ format: 'policy-tree-backup', version: 3, ...value }, null, 2);
    size(content);
    return content;
  }
  function stable(value) {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (isObject(value)) return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
    return JSON.stringify(value);
  }
  function commonConflict(left, right, ignored = new Set()) {
    return Object.keys(left).some(key => !ignored.has(key) && own(right, key) && stable(left[key]) !== stable(right[key]));
  }
  function appendRecords(left, right, label, keyFor = item => item.id || stable(item)) {
    const result = left.map(copy), positions = new Map(result.map((item, index) => [keyFor(item), index]));
    for (const record of right) {
      const key = keyFor(record), position = positions.get(key);
      if (position === undefined) { positions.set(key, result.length); result.push(copy(record)); }
      else {
        if (commonConflict(result[position], record)) fail(`${label}存在相同 ID 的不同历史内容，无法合并。`);
        result[position] = { ...copy(record), ...result[position] };
      }
    }
    return result;
  }
  function appendConfirmations(left, right) {
    const result = left.map(copy);
    for (const record of right) {
      let existing = result.find(item => item.day === record.day);
      if (!existing) { result.push(copy(record)); continue; }
      const current = copy(existing), incoming = copy(record);
      const allowed = new Set(['at', 'registeredOn', 'activation', 'maintenanceAt', 'maintenanceOn', 'alsoRecordedAt', 'alsoRecordedOn']);
      if (commonConflict(current, incoming, allowed)) fail('同一日期的维护确认内容相矛盾。');
      const activation = current.activation ? current : incoming.activation ? incoming : null;
      const times = [...new Set([current.at, incoming.at, current.maintenanceAt, incoming.maintenanceAt, ...(current.alsoRecordedAt || []), ...(incoming.alsoRecordedAt || [])].filter(Boolean))];
      const replacement = { ...incoming, ...current };
      result[result.indexOf(existing)] = replacement;
      // All later edits address the safe object-spread copy.
      existing = replacement;
      // A morning instant can belong to either rule across an upgrade. Keep
      // its original effective day when merging alternative confirmation times.
      const dayByTime = new Map();
      for (const item of [current, incoming]) {
        for (const [at, on] of [[item.at, item.registeredOn], [item.maintenanceAt, item.maintenanceOn], ...Object.entries(item.alsoRecordedOn || {})]) {
          if (!at || !on) continue;
          if (dayByTime.has(at) && dayByTime.get(at) !== on) fail('同一维护时刻的登记业务日相矛盾。');
          dayByTime.set(at, on);
        }
      }
      if (activation) {
        existing.activation = true; existing.at = activation.at;
        const maintenance = times.filter(at => at !== activation.at && recordedDay(at, dayByTime.get(at)) === shiftDay(existing.day, 1));
        if (maintenance.length) existing.maintenanceAt = current.maintenanceAt || maintenance[0];
      }
      const extra = times.filter(at => at !== existing.at && at !== existing.maintenanceAt);
      delete existing.registeredOn; delete existing.maintenanceOn; delete existing.alsoRecordedAt; delete existing.alsoRecordedOn;
      if (dayByTime.has(existing.at)) existing.registeredOn = dayByTime.get(existing.at);
      if (dayByTime.has(existing.maintenanceAt)) existing.maintenanceOn = dayByTime.get(existing.maintenanceAt);
      if (extra.length) {
        existing.alsoRecordedAt = extra;
        const dated = extra.filter(at => dayByTime.has(at));
        if (dated.length) existing.alsoRecordedOn = Object.fromEntries(dated.map(at => [at, dayByTime.get(at)]));
      }
    }
    return result.sort((a, b) => a.day.localeCompare(b.day));
  }
  function mergeNode(current, source, ended) {
    if (Date.parse(current.activatedAt) !== Date.parse(source.activatedAt) || current.parent !== source.parent) fail('相同轮次 ID 的点亮时间或父子关系不同，无法合并。');
    if (ended && current.archived && source.archived && endingConflicts(archiveFact(current), archiveFact(source))) fail('已结束轮次的结算事实不可覆盖。');
    const terminal = current.archived ? current : source.archived ? source : null;
    const result = { ...copy(source), ...copy(current) };
    result.confirmations = appendConfirmations(current.confirmations || [], source.confirmations || []);
    result.changes = appendRecords(current.changes || [], source.changes || [], '修改记录', item => item.id || stable({ at: item.at, before: item.before, after: item.after, note: item.note }));
    result.reflections = appendRecords(current.reflections || [], source.reflections || [], '复盘记录', item => item.id || stable({ at: item.at, note: item.note }));
    if (current.legacyMaintenanceUnknown || source.legacyMaintenanceUnknown) result.legacyMaintenanceUnknown = true;
    if (terminal) {
      for (const key of ['archived', 'endedAt', 'recordedAt', 'recordedOn', 'reason', 'type', 'returnKind', 'returnSourceId', 'lastConfirmedDate', 'missedSubmissionDate', 'triggeredByMissingDate', 'elapsedCalendarDays']) if (terminal[key] !== undefined) result[key] = copy(terminal[key]);
    }
    return result;
  }
  function mergeSeat(current, source) {
    const result = { ...copy(source), ...copy(current) };
    result.cases = appendRecords(current.cases, source.cases, '判例');
    result.records = appendRecords(current.records, source.records, '座位记录');
    if (current.legacySeatBaseline) {
      result.legacySeatBaseline = copy(current.legacySeatBaseline);
      for (const name of chains) {
        const base = result.legacySeatBaseline[name];
        const ids = new Set(current.records.map(item => item.id));
        const added = source.records.filter(item => !ids.has(item.id) && item.chain === name && item.generation === base.generation && (item.type === 'completed' || item.type === 'reservation_success')).length;
        if (added > base.count) fail('新增座位历史与本机当前次数产生分叉，无法合并。');
        if (added) { base.count -= added; base.importedEvidenceCount = (base.importedEvidenceCount || 0) + added; }
      }
    }
    // Heads remain authoritative locally. Conflicting foreign completions or
    // failures will fail the full consistency check, never disappear silently.
    return seat(result);
  }
  function mergeObservation(current, source) {
    for (const key of ['direction', 'date', 'content', 'comparison', 'thread', 'previousId']) if (current[key] !== source[key] && (current[key] !== undefined || source[key] !== undefined)) fail('相同观察 ID 的原文或关联过程不同，无法改写历史。');
    if (stable(current.links.map(item => item.id)) !== stable(source.links.map(item => item.id))) fail('相同观察的关联节点不同，无法改写历史。');
    const links = current.links.map(link => {
      const other = source.links.find(item => item.id === link.id);
      for (const key of ['name', 'rule', 'parent', 'activatedAt', 'direction']) if (link[key] !== other[key]) fail('同一条观察关联的历史节点内容不同，无法改写快照。');
      const result = { ...copy(other), ...copy(link) };
      if (link.archived && other.archived && endingConflicts(archiveFact(link), archiveFact(other))) fail('观察关联的结束事实相矛盾。');
      const terminal = link.archived ? link : other.archived ? other : null;
      if (terminal) for (const key of ['archived', 'endedAt', 'recordedAt', 'recordedOn', 'reason', 'type']) if (terminal[key] !== undefined) result[key] = copy(terminal[key]);
      return result;
    });
    return { ...copy(source), ...copy(current), links };
  }
  function hasLocalFacts(state) {
    return ['nodes', 'archived', 'library', 'observations', 'seats', 'treeHistory', 'closedRounds'].some(key => state[key].length) || !!state.maintenance.lastSubmittedOn || !!state.maintenance.confirmedThrough || state.maintenance.activationDates.length > 0;
  }
  function merge(local, incoming) {
    const current = normalize(local), source = normalize(incoming);
    const localHasFacts = hasLocalFacts(current);
    const byId = (left, right, join) => {
      const result = left.map(copy), positions = new Map(result.map((item, index) => [item.id, index]));
      for (const item of right) {
        const position = positions.get(item.id);
        if (position === undefined) { positions.set(item.id, result.length); result.push(copy(item)); }
        else if (join) result[position] = join(result[position], item);
      }
      return result;
    };
    const markers = byId(current.closedRounds, source.closedRounds, (left, right) => {
      if (endingConflicts(left, right)) fail('相同轮次的结束事实不同，不能撤销已有结算。');
      return { ...copy(right), ...copy(left) };
    });
    const endedIds = new Set(markers.map(item => item.id));
    const archived = byId(current.archived, source.archived, (left, right) => mergeNode(left, right, true));
    const active = byId(current.nodes, source.nodes, (left, right) => mergeNode(left, right, false));
    for (const item of active.filter(item => endedIds.has(item.id))) {
      const index = archived.findIndex(value => value.id === item.id);
      if (index >= 0) archived[index] = current.archived.some(value => value.id === item.id) ? mergeNode(archived[index], item, true) : mergeNode(item, archived[index], true);
      else fail('轮次已结束但归档快照缺失，无法导入旧节点作为当前树。');
      // A persisted marker without a snapshot still prevents resurrection. The
      // incomplete historical reference remains explicitly preserved below.
    }
    const library = byId(current.library, source.library);
    if (library.filter(item => item.status === 'trial').length > 1) fail('两份数据各有正在尝试的国策，请先把当前尝试换回候选库再导入。');
    const progress = localHasFacts ? current.maintenance : source.maintenance;
    const latestObservedDay = [current.maintenance.latestObservedDay, source.maintenance.latestObservedDay].filter(Boolean).sort().at(-1);
    const latestObservedAt = [current.maintenance.latestObservedAt, source.maintenance.latestObservedAt].filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1);
    const legacySources = [...(current.legacySources || []), ...(source.legacySources || []), ...(current.legacySource ? [current.legacySource] : []), ...(source.legacySource ? [source.legacySource] : [])];
    const result = {
      ...copy(source), ...copy(current),
      date: [current.date, source.date, latestObservedDay].filter(Boolean).sort().at(-1),
      nodes: active.filter(item => !endedIds.has(item.id)), archived,
      closedRounds: markers,
      observations: byId(current.observations, source.observations, mergeObservation),
      seats: byId(current.seats, source.seats, mergeSeat),
      library,
      treeHistory: appendRecords(current.treeHistory, source.treeHistory, '国策历史'),
      maintenance: { ...copy(source.maintenance), ...copy(current.maintenance), ...copy(progress), activationDates: [...new Set([...current.maintenance.activationDates, ...source.maintenance.activationDates])].sort(), ...(latestObservedDay ? { latestObservedDay } : {}), ...(latestObservedAt ? { latestObservedAt } : {}) },
      ...(source.importNotice ? { importNotice: source.importNotice } : {}),
      ...(legacySources.length ? { legacySources: [...new Map(legacySources.map(item => [stable(item), item])).values()] } : {}),
    };
    const validated = normalize(result);
    size(JSON.stringify(validated));
    return validated;
  }
  window.PreviewBackup = { serialize, parse, merge, validate: normalize, validateSeats: value => { const result = array(value, '神圣座位', 100).map(seat); unique(result, '神圣座位'); return result; } };
}());
