/* Weekly Bingo owns one key; the workspace owns its lock and commit boundary. */
(function () {
  'use strict';
  const B = window.CvpWeeklyBingo, writer = window.CvpWriter, runtime = window.PreviewRuntime;
  const KEY = 'policy-tree:weekly-bingo:v1', FORMAT = 'weekly-bingo-backup', VERSION = 1;
  const codec = window.CvpMasterEnvelope.codecFor({ id: B.KIT_ID, format: FORMAT, version: VERSION, localFormat: 'cvp-kit-local' });
  const storage = {
    getItem: key => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: key => localStorage.removeItem(key),
  };
  const dayOf = at => window.CvpClock.businessDay(at);
  const today = () => dayOf(runtime.now());
  let view = null, notify = null, watching = null, timer = null, last = null, seen = false;

  function unpack(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('周度破冰板备份格式无效。');
    const { format, version, ...state } = data;
    if (format !== FORMAT || version !== VERSION) throw new Error('周度破冰板备份格式或版本不支持。');
    return B.validateState(state);
  }
  function read() {
    const raw = storage.getItem(KEY);
    if (raw === null) {
      if (seen) throw new Error('周度破冰板本机记录已被移除，已停止写入。');
      return { state: B.createInitialState(), revision: 0, exists: false };
    }
    const decoded = codec.decode(JSON.parse(raw));
    return { state: unpack(decoded.state), revision: decoded.revision, exists: true };
  }
  // Replay normalizes the snapshot, but preserves payload key order. Compare
  // JSON structure, not insertion order in a backup produced elsewhere.
  function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
  }
  function merge(local, incoming) {
    const size = Math.min(local.trace.length, incoming.trace.length);
    for (let i = 0; i < size; i++) {
      if (!same(local.trace[i], incoming.trace[i])) throw new Error('周度破冰板历史已分叉，不能合并。');
    }
    return local.trace.length >= incoming.trace.length ? local : incoming;
  }
  function save(base, next, at) {
    if (!writer.canWrite()) throw new Error('当前窗口只读，本次操作未保存。');
    if (same(base.state, next) && (base.exists || !next.trace.length)) return next;
    const state = B.validateState(next);
    const revision = base.revision + 1;
    window.CvpCommit.apply(storage, [{ key: KEY, value: JSON.stringify(codec.encode({ state, revision, savedAt: at })) }]);
    seen = true;
    return state;
  }
  function refresh({ settle = false } = {}) {
    const at = runtime.now(), day = dayOf(at);
    try {
      const base = read();
      let next = base.state;
      if (settle && writer.canWrite()) {
        for (const w of B.getUnsettledPastWeeks(next, day)) {
          if (!w.pendingCellIds.length) next = B.settleWeekIfReady(next, w.weekKey, day);
        }
        if (next.trace.length !== base.state.trace.length) save(base, next, at);
      }
      seen ||= base.exists;
      last = next;
      view?.update({ state: next, day, canWrite: writer.canWrite() });
    } catch (error) {
      view?.update({ state: last || B.createInitialState(), day, canWrite: false, error: '无法读取或结算周盘：' + error.message });
    }
  }
  function onStorage(event) { if (event.key === KEY || event.key === null) refresh(); }
  function onFocus() { refresh({ settle: true }); }
  function change(expected, command) {
    const base = read(), at = runtime.now(), day = dayOf(at);
    if (!same(base.state, expected)) throw new Error('本机周盘已变化，请先保留输入，再刷新页面。');
    const next = save(base, command(base.state, day), at);
    last = next;
    notify?.();
    return { state: next, day, canWrite: writer.canWrite() };
  }
  function summary() {
    const state = read().state, day = today();
    const week = state.weeks[B.getIsoWeekInfo(day).weekKey];
    return { done: week?.cells.filter(c => c?.status === 'done').length || 0,
      lines: week?.hitLines.length || 0, pending: B.getUnsettledPastWeeks(state, day).length };
  }
  const kit = {
    id: B.KIT_ID, name: '周度破冰板', version: 'v1', storageKey: () => KEY,
    mount(container, context) {
      notify = context.notifyStatusChange;
      view = window.PreviewWeeklyBingo.create(container, { change });
      refresh({ settle: true });
      watching = writer.subscribe(state => {
        // A rollback failure freezes the lock synchronously. Do not write from a lock notification.
        refresh({ settle: state.owned && !state.frozen });
      });
      window.addEventListener('storage', onStorage);
      window.addEventListener('focus', onFocus);
      window.addEventListener('pageshow', onFocus);
      document.addEventListener('visibilitychange', onFocus);
      timer = window.setInterval(onFocus, 30000);
    },
    unmount() {
      watching?.(); watching = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
      view?.remove(); view = null; notify = null;
    },
    reload({ afterRollback = false } = {}) {
      if (afterRollback) { seen = false; last = null; }
      refresh();
    },
    getStatusSummary: summary,
    statusLine() {
      const { done, lines, pending } = summary();
      return { alert: false, parts: pending ? [{ count: pending, text: '周待结算' }] :
        [{ label: '本周', count: done, text: '格搞定' }, { count: lines, text: '条连线' }] };
    },
    peekMetrics() { return B.peekMetrics(read().state); },
    exportData() { return { format: FORMAT, version: VERSION, ...read().state }; },
    validateAndImportData(data, { dryRun = false } = {}) {
      const incoming = unpack(data), base = read(), next = merge(base.state, incoming);
      if (dryRun) return { weeks: Object.keys(next.weeks).length, events: next.trace.length };
      last = save(base, next, runtime.now());
      view?.update({ state: last, day: today(), canWrite: writer.canWrite() });
    },
  };
  window.WeeklyBingoKit = window.CvpKitRegistry.register(Object.freeze(kit));
}());
