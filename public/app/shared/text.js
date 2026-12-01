/* Shared string helpers. Loaded before every module that renders markup. */
(function () {
  'use strict';
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  window.CvpText = Object.freeze({
    escape: value => String(value ?? '').replace(/[&<>"']/g, char => entities[char]),
  });
}());
