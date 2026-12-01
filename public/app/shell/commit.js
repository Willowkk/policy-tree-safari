/* Multi-key commit for the workspace. localStorage has no transaction, so this
   snapshots every affected key, writes in order, and restores the exact raw
   strings — revision included — when any write fails. If restoring itself
   fails, the workspace is frozen rather than pretending the rollback worked. */
(function () {
  'use strict';
  function fail(code, message) { const error = new Error(message); error.code = code; return error; }

  function apply(storage, writes) {
    if (!Array.isArray(writes) || !writes.length) throw fail('INVALID_WRITES', '没有需要提交的写入。');
    const keys = [...new Set(writes.map(write => write.key))];
    const snapshot = keys.map(key => ({ key, value: storage.getItem(key) }));

    for (const write of writes) {
      try {
        if (write.value === null || write.value === undefined) storage.removeItem(write.key);
        else storage.setItem(write.key, write.value);
      } catch (error) {
        const restored = restore(storage, snapshot);
        if (!restored) {
          const reason = write.key + ' 写入失败（' + (error?.message || '未知错误') + '），且回滚未完成';
          window.CvpWriter?.freeze?.(reason + '。请立即导出备份。');
          throw fail('ROLLBACK_FAILED', reason + '。本机记录可能只更新了一部分，请立即导出备份并停止编辑。');
        }
        throw fail('WRITE_FAILED', write.key + ' 写入失败（' + (error?.message || '未知错误') + '）。所有改动已回滚，本机记录保持写入前的状态。');
      }
    }

    return { keys, writes: writes.length };
  }

  /* Reverse order, newest first: a later write can never depend on an earlier
     one being absent, and restoring in reverse mirrors how they landed. */
  function restore(storage, snapshot) {
    for (const entry of [...snapshot].reverse()) {
      try {
        if (entry.value === null) storage.removeItem(entry.key);
        else storage.setItem(entry.key, entry.value);
      } catch (_) {
        return false;
      }
    }
    return true;
  }

  /* Same guarantee for callers that write through their own stores: snapshot
     the keys, run the work, restore everything if any of it throws. */
  function run(storage, keys, action) {
    if (!Array.isArray(keys) || !keys.length) throw fail('INVALID_WRITES', '没有需要提交的写入。');
    const snapshot = [...new Set(keys)].map(key => ({ key, value: storage.getItem(key) }));
    try {
      return action();
    } catch (error) {
      const restored = restore(storage, snapshot);
      const reason = error?.message || '写入失败';
      if (!restored) {
        window.CvpWriter?.freeze?.(reason + '，且回滚未完成。请立即导出备份。');
        throw fail('ROLLBACK_FAILED', reason + '，且回滚未完成。本机记录可能只更新了一部分，请立即导出备份并停止编辑。');
      }
      throw fail('WRITE_FAILED', reason + '。所有改动已回滚，本机记录保持写入前的状态。');
    }
  }

  window.CvpCommit = Object.freeze({ apply, run });
}());
