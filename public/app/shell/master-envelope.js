(function () {
  'use strict';

  const app = 'cvp_kits_suite';
  const policyTree = 'policy_tree';
  const version = 4;
  const maxBytes = 20 * 1024 * 1024;
  const masterFields = new Set(['envelope_version', 'app', 'exported_at', 'active_kits', 'payload', 'revision']);
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const policyBackupV3 = value => value?.format === 'policy-tree-backup' && value.version === 3;
  const policyLocalV3 = value => value?.format === 'policy-tree-growth-local' && value.version === 3;
  const isMaster = value => own(value, 'envelope_version') || value.app === app;
  const validRevision = value => Number.isSafeInteger(value) && value >= 0;

  function checkSize(content) {
    if (new TextEncoder().encode(content).byteLength > maxBytes) {
      throw new Error('JSON 备份需小于 20 MiB。');
    }
  }

  function isoTimestamp(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
      return false;
    }
    const calendar = new Date(value.slice(0, 10) + 'T12:00:00.000Z');
    return Number.isFinite(Date.parse(value)) &&
      Number.isFinite(calendar.getTime()) &&
      calendar.toISOString().slice(0, 10) === value.slice(0, 10);
  }

  function validateMaster(value) {
    if (!record(value) || value.envelope_version !== version || value.app !== app ||
        Object.keys(value).some(key => !masterFields.has(key))) {
      throw new Error('此 CVP Kits 备份格式或版本暂不支持。');
    }
    if (!isoTimestamp(value.exported_at)) {
      throw new Error('CVP Kits 备份时间无效。');
    }
    const { active_kits: kits, payload } = value;
    if (!Array.isArray(kits) || !kits.length || !record(payload) ||
        kits.some(id => typeof id !== 'string' || !id.trim() || !own(payload, id) || payload[id] === undefined) ||
        new Set(kits).size !== kits.length || Object.keys(payload).length !== kits.length) {
      throw new Error('CVP Kits 的模块清单与备份数据不匹配。');
    }
    if (own(value, 'revision') && !validRevision(value.revision)) {
      throw new Error('CVP Kits 本机记录版本无效。');
    }
    return value;
  }

  function envelope(payload, at) {
    return validateMaster({
      envelope_version: version,
      app,
      exported_at: at,
      active_kits: record(payload) ? Object.keys(payload) : [],
      payload,
    });
  }

  function serialize(payload, at) {
    const content = JSON.stringify(envelope(payload, at));
    checkSize(content);
    return content;
  }

  function policyPayload(backup) {
    return { [policyTree]: backup };
  }

  function parse(content) {
    if (typeof content !== 'string') throw new Error('请选择 JSON 文本文件。');
    checkSize(content);
    let value;
    try { value = JSON.parse(content); }
    catch (_) { throw new Error('JSON 无法解析，请选择完整的备份文件。'); }
    if (!record(value)) throw new Error('JSON 备份格式无效。');
    if (isMaster(value)) return { payload: validateMaster(value).payload, migrated: false };
    if (policyBackupV3(value)) return { payload: policyPayload(value), migrated: true };

    const backup = window.PreviewBackup;
    const state = policyLocalV3(value) ? backup.validate(value.state) : backup.parse(content);
    return { payload: policyPayload(JSON.parse(backup.serialize(state))), migrated: true };
  }

  // Store writes one record on the original storage key, under the same lock.
  // Older clients reject this wrapper before they can overwrite it. Every kit's
  // local record uses the same envelope and revision rules, only the payload key
  // and the payload's own format differ.
  function codecFor(spec) {
    const { id, format, version, localFormat = 'policy-tree-growth-local' } = spec;
    const matches = value => value?.format === format && value.version === version;
    return Object.freeze({
      decode(value, raw, at) {
        if (record(value) && isMaster(value)) {
          const saved = validateMaster(value);
          const backup = saved.payload[id];
          if (!own(saved, 'revision') || saved.active_kits.length !== 1 || !matches(backup)) {
            throw new Error('CVP Kits 本机记录格式无效。');
          }
          return {
            format: localFormat,
            version: 3,
            revision: saved.revision,
            savedAt: saved.exported_at,
            state: backup,
          };
        }
        // Only Policy Tree has released single-app records to migrate.
        if (id !== policyTree) throw new Error('CVP Kits 本机记录格式无效。');
        const previous = policyLocalV3(value) ? value : window.PreviewMigration.decode(value, raw, at);
        return { ...previous, needsMigration: true };
      },
      encode({ state, revision, savedAt }) {
        if (!validRevision(revision)) throw new Error('CVP Kits 本机记录版本无效。');
        const backup = { format, version, ...state };
        return { ...envelope({ [id]: backup }, savedAt), revision };
      },
    });
  }

  const localCodec = codecFor({ id: policyTree, format: 'policy-tree-backup', version: 3 });

  window.CvpMasterEnvelope = Object.freeze({ serialize, parse, localCodec, codecFor });
})();
