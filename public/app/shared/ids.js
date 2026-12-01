/* Shared identifier helper. The prefix only matters when randomUUID is absent. */
(function () {
  'use strict';
  function create(prefix) {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  }
  window.CvpIds = Object.freeze({ create });
}());
