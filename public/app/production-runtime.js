/* Production always uses the device clock and the original local data key. */
(function () {
  'use strict';
  function now() { return new Date().toISOString(); }
  function day() { return window.PreviewLedger.today(now()); }
  window.PreviewRuntime = {
    now, day, production: true, audit: false,
    storageKey: 'policy-tree:local:v1',
    mountAuditTools() {},
  };
}());
