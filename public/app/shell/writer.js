/* The workspace-wide write lock. One origin, one writer, whichever kit asks.
   Kits never touch navigator.locks themselves: they ask CvpWriter.canWrite(). */
(function () {
  'use strict';
  const NAME = 'cvp-kits:writer';
  let supported = typeof navigator?.locks?.request === 'function';
  let owned = false, pending = false, frozenReason = null, releaseLock = null, pendingPromise = null;
  const listeners = new Set();

  function snapshot() { return Object.freeze({ supported, owned, pending, frozen: frozenReason !== null }); }

  function notify() {
    const state = snapshot();
    for (const listener of [...listeners]) {
      try { listener(state); } catch (_) { /* A broken listener must not break the lock. */ }
    }
  }

  function canWrite() { return owned && frozenReason === null; }

  function status() {
    if (frozenReason !== null) return 'frozen';
    if (owned) return 'primary';
    if (pending) return 'pending';
    return supported ? 'readonly' : 'unsupported';
  }

  function acquire() {
    if (frozenReason !== null) return Promise.resolve('frozen');
    if (owned) return Promise.resolve('acquired');
    if (pendingPromise) return pendingPromise;
    if (!supported) return Promise.resolve('unsupported');
    pending = true;
    notify();
    pendingPromise = new Promise(resolve => {
      navigator.locks.request(NAME, { mode: 'exclusive', ifAvailable: true }, lock => {
        if (!lock) {
          pending = false; pendingPromise = null; notify();
          resolve('blocked');
          return undefined;
        }
        owned = true; pending = false; notify();
        resolve('acquired');
        // Hold the lock until the page releases it, reloads, or is hidden.
        return new Promise(done => {
          releaseLock = () => {
            releaseLock = null; owned = false; pendingPromise = null;
            notify(); done();
          };
        });
      }).catch(error => {
        pending = false; pendingPromise = null;
        if (error?.name === 'SecurityError' || error?.name === 'NotSupportedError') supported = false;
        notify();
        resolve('failed');
      });
    });
    return pendingPromise;
  }

  function release() { if (releaseLock) releaseLock(); }

  function freeze(reason) {
    if (frozenReason !== null) return;
    frozenReason = reason || '写入已停止';
    // Releasing already notifies; only shout when there was nothing to release.
    if (releaseLock) release(); else notify();
  }

  window.CvpWriter = Object.freeze({
    NAME, acquire, release, freeze,
    canWrite, status, pending: () => pending, supported: () => supported,
    frozen: () => frozenReason !== null, frozenReason: () => frozenReason,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  });
}());
