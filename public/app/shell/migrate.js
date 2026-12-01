/* A1: move seats out of the combined Policy Tree record exactly once.
   Runs only while the workspace lock is held, writes both keys through
   CvpCommit, then reads both back before reporting success. */
(function () {
  'use strict';
  const FORMAT = 'sacred-seat-backup';
  const VERSION = 1;

  function seats({ storage, now, policy, sacred }) {
    let raw;
    try { raw = storage.getItem(policy.key); } catch (_) { return { moved: 0, error: '无法读取本机国策记录，未拆分座位。' }; }
    if (raw === null) return { moved: 0 };

    let decoded;
    try { decoded = policy.codec.decode(JSON.parse(raw), raw, now()); }
    catch (_) { return { moved: 0, error: '本机国策记录无法解析，未拆分座位。' }; }
    if (!Number.isSafeInteger(decoded.revision)) return { moved: 0 };

    const policyState = decoded.state;
    if (!policyState || typeof policyState !== 'object') return { moved: 0, error: '本机国策记录缺少正文，未拆分座位。' };
    const pending = Array.isArray(policyState.seats) ? policyState.seats : [];
    if (!pending.length) return { moved: 0 };

    let existing = [], sacredRevision = 0;
    let sacredRaw = null;
    try { sacredRaw = storage.getItem(sacred.key); } catch (_) { return { moved: 0, error: '无法读取神圣座位记录，未做任何更改。' }; }
    if (sacredRaw !== null) {
      try {
        const saved = sacred.codec.decode(JSON.parse(sacredRaw), sacredRaw, now());
        existing = saved.state.seats || [];
        sacredRevision = saved.revision;
      } catch (_) {
        return { moved: 0, error: '神圣座位记录无法解析，为避免覆盖已停止拆分。' };
      }
    }

    let merged;
    try { merged = window.CvpSeats.merge(existing, pending); }
    catch (error) { return { moved: 0, error: '座位数据与现有记录冲突，未做任何更改：' + error.message }; }

    const at = now();
    const sacredNext = JSON.stringify(sacred.codec.encode({
      state: { format: FORMAT, version: VERSION, seats: merged }, revision: sacredRevision + 1, savedAt: at,
    }));
    const policyNext = JSON.stringify(policy.codec.encode({
      state: { ...policyState, seats: [] }, revision: decoded.revision + 1, savedAt: at,
    }));

    window.CvpCommit.apply(storage, [
      { key: sacred.key, value: sacredNext },
      { key: policy.key, value: policyNext },
    ]);

    // Read back through the same codecs: the commit is only done if both keys
    // decode to what we intended.
    const checkSacred = sacred.codec.decode(JSON.parse(storage.getItem(sacred.key)), storage.getItem(sacred.key), at);
    const checkPolicy = policy.codec.decode(JSON.parse(storage.getItem(policy.key)), storage.getItem(policy.key), at);
    if ((checkSacred.state.seats || []).length !== merged.length || (checkPolicy.state.seats || []).length !== 0) {
      throw Object.assign(new Error('座位拆分后回读校验失败，请立即导出备份。'), { code: 'MIGRATION_VERIFY_FAILED' });
    }
    return { moved: pending.length, total: merged.length };
  }

  window.CvpMigrate = Object.freeze({ seats });
}());
