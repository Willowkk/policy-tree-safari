/* Sacred Seats domain: validation and merge. Shared by the kit, its store and
   the import path so a seat has exactly one definition in the workspace. */
(function () {
  'use strict';
  const FORMAT = 'sacred-seat-backup';
  const VERSION = 1;
  const CHAINS = ['main', 'aux'];
  const RECORD_TYPES = new Set(['completed', 'reservation_success', 'allowed', 'failed', 'edited', 'reserved', 'started']);
  const clone = value => JSON.parse(JSON.stringify(value));
  function fail(message) { throw new Error(message); }

  function text(value, max, empty = false) { return typeof value === 'string' && value.length <= max && (empty || !!value.trim()); }
  function number(value, min = 0) { return Number.isSafeInteger(value) && value >= min && value <= 1000000; }

  function one(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('座位数据无效。');
    const seat = clone(raw);
    if (!text(seat.id, 512) || !text(seat.name, 100) || !text(seat.rule, 20000)) fail('座位名称、规则或 ID 无效。');
    seat.task = seat.task === undefined ? '' : seat.task;
    if (!text(seat.task, 20000, true)) fail('座位任务无效。');
    if (!Array.isArray(seat.cases) || seat.cases.length > 2000 || !Array.isArray(seat.records) || seat.records.length > 10000) fail('座位判例或历史格式无效。');
    for (const chain of CHAINS) if (!seat[chain] || !number(seat[chain].count) || !number(seat[chain].generation, 1)) fail('座位链次数或代次无效。');
    for (const [label, records] of [['判例', seat.cases], ['座位记录', seat.records]]) {
      const seen = new Set();
      for (const record of records) {
        if (!record || typeof record !== 'object' || !text(record.id, 512) || seen.has(record.id) || !text(record.at, 64) || !Number.isFinite(Date.parse(record.at))) fail(label + '的 ID 或时间无效。');
        seen.add(record.id);
        if (!CHAINS.includes(record.chain) || !number(record.generation, 1) || record.generation > seat[record.chain].generation) fail(label + '所属链或代次无效。');
        if (label === '判例' && !text(record.condition, 20000)) fail('判例条件无效。');
        if (label === '座位记录') {
          record.task ??= '';
          record.note ??= '';
          if (!RECORD_TYPES.has(record.type) || !text(record.task, 20000, true) || !text(record.note, 20000, true)) fail('座位历史内容无效。');
          if (record.before !== undefined && !text(record.before, 40200, true)) fail('座位历史内容无效。');
          if (record.after !== undefined && !text(record.after, 40200, true)) fail('座位历史内容无效。');
          if (record.oldCount !== undefined && !number(record.oldCount)) fail('座位历史内容无效。');
        }
      }
    }
    return seat;
  }

  function validate(list) {
    if (!Array.isArray(list) || list.length > 100) fail('座位数据无效或数量超限。');
    const result = list.map(one);
    if (new Set(result.map(seat => seat.id)).size !== result.length) fail('神圣座位的 ID 重复。');
    return result;
  }

  function state(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('座位记录格式无效。');
    if (value.format !== FORMAT || value.version !== VERSION) fail('座位记录版本无效。');
    return { format: FORMAT, version: VERSION, seats: validate(value.seats === undefined ? [] : value.seats) };
  }

  function payload(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('神圣座位备份格式无效。');
    if (value.format !== FORMAT || value.version !== VERSION) fail('神圣座位备份版本暂不支持。');
    return { format: FORMAT, version: VERSION, seats: validate(value.seats === undefined ? [] : value.seats) };
  }

  /* Local records win on counters and text; histories merge by id. An id that
     carries different content on both sides is a contradiction, not a merge. */
  function mergeOne(current, incoming) {
    const cases = appendUnique(current.cases, incoming.cases, '判例');
    const records = appendUnique(current.records, incoming.records, '座位记录');
    return one({ ...clone(incoming), ...clone(current), cases, records });
  }

  function appendUnique(current, incoming, label) {
    const result = clone(current);
    const index = new Map(result.map(item => [item.id, item]));
    for (const item of incoming) {
      const existing = index.get(item.id);
      if (!existing) { result.push(clone(item)); index.set(item.id, item); continue; }
      if (JSON.stringify(existing) !== JSON.stringify(item)) fail(label + '存在同 ID 但内容不同的记录，无法合并。');
    }
    return result;
  }

  function merge(currentList, incomingList) {
    const current = validate(currentList === undefined ? [] : currentList);
    const incoming = validate(incomingList === undefined ? [] : incomingList);
    const result = current.map(clone);
    const index = new Map(result.map((seat, position) => [seat.id, position]));
    for (const item of incoming) {
      const position = index.get(item.id);
      if (position === undefined) { index.set(item.id, result.length); result.push(clone(item)); }
      else result[position] = mergeOne(result[position], item);
    }
    return validate(result);
  }

  function violatedChains(seat) {
    return CHAINS.filter(chain => seat[chain].count === 0 && seat.records.some(record =>
      record.type === 'failed' && record.chain === chain && record.generation === seat[chain].generation - 1)).length;
  }

  window.CvpSeats = Object.freeze({ FORMAT, VERSION, validate, state, payload, merge, violatedChains });
}());
