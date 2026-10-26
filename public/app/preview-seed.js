/* Only an untouched, locally-created example may be replaced during restore. */
(function () {
  'use strict';
  const collections = ['nodes', 'archived', 'library', 'observations', 'seats', 'treeHistory', 'closedRounds'];
  const copy = value => JSON.parse(JSON.stringify(value));
  function stateCopy(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('预览数据格式无效。');
    let state;
    try { state = copy(value); } catch (_) { throw new Error('预览数据无法读取。'); }
    for (const field of collections) {
      if (state[field] === undefined) state[field] = [];
      if (!Array.isArray(state[field])) throw new Error('预览记录集合无效。');
    }
    if (state.maintenance === undefined) state.maintenance = {};
    if (!state.maintenance || typeof state.maintenance !== 'object' || Array.isArray(state.maintenance)) throw new Error('预览维护状态无效。');
    if (state.maintenance.confirmedThrough === undefined) state.maintenance.confirmedThrough = '';
    if (state.maintenance.lastSubmittedOn === undefined) state.maintenance.lastSubmittedOn = null;
    if (state.maintenance.activationDates === undefined) state.maintenance.activationDates = [];
    if (!Array.isArray(state.maintenance.activationDates)) throw new Error('预览点亮日期无效。');
    return state;
  }
  function stable(value) {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
    return JSON.stringify(value);
  }
  function fingerprint(state) {
    const facts = {};
    for (const field of collections) facts[field] = state[field];
    const maintenance = state.maintenance;
    facts.maintenance = {
      confirmedThrough: maintenance.confirmedThrough,
      lastSubmittedOn: maintenance.lastSubmittedOn,
      armedOn: maintenance.armedOn === undefined ? null : maintenance.armedOn,
      activationDates: maintenance.activationDates,
    };
    // A full canonical string avoids hash collisions and does not depend on
    // object property insertion order. Observation clocks are not facts.
    return 'preview-seed-v1:' + stable(facts);
  }
  function mark(value) {
    const state = stateCopy(value);
    state.previewSeed = true;
    state.seedFingerprint = fingerprint(state);
    return state;
  }
  function isPristine(value) {
    if (!value || value.previewSeed !== true || typeof value.seedFingerprint !== 'string') return false;
    try { return fingerprint(stateCopy(value)) === value.seedFingerprint; }
    catch (_) { return false; }
  }
  function changed(value) {
    const state = stateCopy(value);
    delete state.previewSeed;
    delete state.seedFingerprint;
    return state;
  }
  function emptyForRestore(value) {
    if (!isPristine(value)) throw new Error('当前数据已有维护、记录或修改，不能当作未使用示例替换。');
    const original = stateCopy(value);
    const maintenance = { confirmedThrough: '', lastSubmittedOn: null, activationDates: [] };
    for (const field of ['latestObservedDay', 'latestObservedAt']) {
      if (original.maintenance[field] !== undefined) maintenance[field] = original.maintenance[field];
    }
    return { date: original.date, ...Object.fromEntries(collections.map(field => [field, []])), maintenance };
  }
  window.PreviewSeed = { mark, isPristine, changed, emptyForRestore };
}());
