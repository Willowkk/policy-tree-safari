/* Shared value helpers. Deep clone intentionally mirrors a JSON round trip. */
(function () {
  'use strict';
  window.CvpValues = Object.freeze({
    clone: value => JSON.parse(JSON.stringify(value)),
  });
}());
