/* Production always uses the device clock and the original local data key. */
(function () {
  'use strict';
  function now() { return new Date().toISOString(); }
  // Natural Beijing calendar day: used for filenames and display, never for the
  // tree's noon-based logical day.
  function day() { return window.CvpClock.dayOf(now()); }
  window.PreviewRuntime = {
    now, day, production: true, audit: false,
    storageKey: 'policy-tree:local:v1',
    mountAuditTools() {},
  };
}());
