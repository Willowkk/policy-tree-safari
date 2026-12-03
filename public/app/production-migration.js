/* The sole bridge from released v0.3/v0.4 local records into the strict ledger.
 * Decoding is pure; PreviewStore persists the new envelope only with write ownership.
 * The exact original record remains inside every future complete backup.
 */
(function () {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  function fail(code, message) { throw Object.assign(new Error(message), { code }); }
  function decode(value, originalRecord, at) {
    if (!value || value.format !== 'policy-tree-local' || ![1, 2].includes(value.version) ||
        !Number.isSafeInteger(value.revision) || value.revision < 0 ||
        typeof value.savedAt !== 'string' || !Number.isFinite(Date.parse(value.savedAt)) ||
        !value.state || value.state.schemaVersion !== 1 || typeof originalRecord !== 'string') {
      fail('UNSUPPORTED_LOCAL_RECORD', '本机记录格式或版本不支持迁移，原记录未覆盖。');
    }
    if (!Number.isFinite(Date.parse(at))) fail('INVALID_MIGRATION_TIME', '当前时间无效，原记录未覆盖。');
    if (Date.parse(value.savedAt) > Date.parse(at)) fail('CLOCK_REVERSED', '当前时间早于本机记录，已暂停迁移，原记录保留。');
    const B = window.PreviewBackup;
    const state = B.parse(originalRecord);
    const day = window.CvpClock.effectiveDay(at, state.date);
    if (state.date > day) fail('CLOCK_REVERSED', '当前日期早于历史记录，已暂停迁移，原记录保留。');
    // Reflection events have exact text/times even when older node snapshots
    // did not yet carry a per-round reflection array. Keep them readable too.
    for (const node of [...state.nodes, ...state.archived]) {
      const references = state.treeHistory.filter(event => event.type === 'reflection' && event.policyId === node.id);
      const existing = new Set((node.reflections || []).map(item => item.id));
      node.reflections ||= [];
      for (const event of references) if (!existing.has(event.id)) node.reflections.push(clone(event));
    }
    state.date = day;
    state.maintenance.confirmedThrough = '';
    state.maintenance.lastSubmittedOn = null;
    if (state.nodes.length) state.maintenance.armedOn = day;
    state.maintenance.latestObservedDay = day;
    state.maintenance.latestObservedAt = new Date(at).toISOString();
    state.localMigration = {
      version: 1,
      migratedAt: new Date(at).toISOString(),
      sourceFormat: value.format,
      sourceVersion: value.version,
      sourceRevision: value.revision,
      sourceSavedAt: value.savedAt,
      originalRecord,
      notice: '旧版没有逐日维护确认依据；已确认天数不补造，从本次迁移当天开始执行每日维护规则。完整原始存档已保留。',
    };
    return {
      format: 'policy-tree-growth-local', version: 3,
      revision: value.revision, savedAt: value.savedAt,
      state: B.validate(clone(state)),
    };
  }
  window.PreviewMigration = Object.freeze({ decode });
})();
