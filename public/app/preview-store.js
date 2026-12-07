(function () {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  // Best effort and exactly once: an origin either becomes persistent or stays
  // best-effort, and neither outcome may influence a save.
  let persistenceRequested = false;
  function requestPersistence() {
    if (persistenceRequested) return;
    persistenceRequested = true;
    try {
      const manager = globalThis.navigator?.storage;
      if (typeof manager?.persist !== 'function') return;
      const pending = manager.persist();
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch (_) { /* Persistence is a hint; never surface it. */ }
  }
  function create({ storage, key, initial, validate, settle, now, canWrite = () => true, decodeLegacy, codec, format = 'policy-tree-growth-local' }) {
    let memory = null, revision = 0, seen = false, issue = null;
    const fail = (code, message) => Object.assign(new Error(message), { code });
    function read() {
      let raw;
      try { raw = storage.getItem(key); } catch (_) { throw fail('STORAGE_UNAVAILABLE', '无法读取本机记录，已停止写入。'); }
      if (raw === null) { if (seen) throw fail('STORAGE_REMOVED', '本机记录已被移除，已保留页面内容，请先导出备份。'); return null; }
      try {
        let value = JSON.parse(raw);
        let needsMigration = false;
        if (codec) {
          value = codec.decode(value, raw, now());
          needsMigration = value.needsMigration === true;
        } else if (value?.format !== format || value.version !== 3) {
          if (typeof decodeLegacy !== 'function') throw new Error();
          value = decodeLegacy(value, raw, now());
          needsMigration = true;
        }
        if (!value || value.format !== format || value.version !== 3 || !Number.isSafeInteger(value.revision) || value.revision < 0 || !Number.isFinite(Date.parse(value.savedAt))) throw new Error();
        const state = validate(value.state); seen = true;
        return { ...value, state, needsMigration };
      } catch (error) { if (error?.code === 'CLOCK_REVERSED') throw error; throw fail('STORAGE_CORRUPT', '本机记录无法校验，已停止写入，原始内容未被覆盖。'); }
    }
    const ensureWriter = () => { if (!canWrite()) throw fail('READ_ONLY', '当前窗口只读，本次操作未保存；原记录保留。'); };
    function write(state, previousRevision, at) {
      ensureWriter();
      const normalized = validate(state);
      const envelope = { format, version: 3, revision: previousRevision + 1, savedAt: at, state: normalized };
      try { storage.setItem(key, JSON.stringify(codec ? codec.encode(envelope) : envelope)); } catch (_) { throw fail('STORAGE_WRITE_FAILED', '保存失败，本次操作尚未生效；原记录保留，请先导出备份。'); }
      memory = clone(normalized); revision = envelope.revision; seen = true; issue = null;
      requestPersistence();
      return clone(memory);
    }
    function load() {
      try {
        if (!canWrite()) { const readonly = peek(); if (!readonly.ok) throw readonly.error; ensureWriter(); }
        const stored = read(); const original = stored?.state || validate(initial());
        // Retain the last valid snapshot if settlement cannot be saved.
        memory = clone(original); revision = stored?.revision || 0;
        const at = now(); const next = validate(settle(clone(original), at));
        if (!stored || stored.needsMigration || JSON.stringify(next) !== JSON.stringify(original)) return { ok: true, state: write(next, revision, at) };
        issue = null; return { ok: true, state: clone(memory) };
      } catch (error) { issue = error; return { ok: false, state: memory ? clone(memory) : null, error }; }
    }
    function peek({ afterRollback = false } = {}) {
      if (afterRollback) { seen = false; memory = null; revision = 0; issue = null; }
      try { const stored = read(); if (stored) { memory = clone(stored.state); revision = stored.revision; } return { ok: true, state: memory ? clone(memory) : null }; }
      catch (error) { issue = error; return { ok: false, state: memory ? clone(memory) : null, error }; }
    }
    function transact(transform, options = {}) {
      let settled = false, original = null;
      try {
        ensureWriter();
        const stored = read(); if (!stored && !memory) throw fail('NOT_READY', '请先读取本机记录。');
        original = clone(stored?.state || memory); const at = now();
        const base = options.settleFirst === false ? original : settle(clone(original), at);
        let nextRevision = stored?.revision ?? revision;
        // A mandatory closure cannot be rolled back because a later edit/import
        // fails. Archive + removal are persisted together before the follow-up.
        const previousEnded = new Set((original.archived || []).map(item => item.id));
        if (stored?.needsMigration || (base.archived || []).some(item => !previousEnded.has(item.id))) {
          write(base, nextRevision, at); nextRevision = revision; settled = true;
        }
        const result = transform(clone(base), at, clone(original));
        const next = validate(result === undefined ? base : result);
        const saved = write(next, nextRevision, at);
        return { ok: true, state: saved, previous: original, settled };
      } catch (error) { issue = error; return { ok: false, state: memory ? clone(memory) : null, previous: original, settled, error }; }
    }
    /* Hold an in-memory record without writing: lets a kit start from an empty
       state without turning a dry run into a save. */
    function prime(state) {
      memory = clone(validate(state)); revision = 0; issue = null;
    }
    return { load, peek, prime, transact, snapshot: () => memory ? clone(memory) : null, error: () => issue, revision: () => revision };
  }
  window.PreviewStore = { create };
})();
