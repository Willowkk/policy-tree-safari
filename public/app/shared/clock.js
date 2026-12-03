/* Shared business-day helpers. The validation messages are part of the contract
   with PreviewLedger, so they are preserved word for word. */
(function () {
  'use strict';
  const ZONE = 'Asia/Shanghai';
  const DAY_MS = 86400000;
  function fail(code, message) { const error = new Error(message); error.code = code; throw error; }
  function calendar(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('INVALID_DATE', '日期格式应为 YYYY-MM-DD。');
    const parsed = new Date(value + 'T12:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail('INVALID_DATE', '日期不存在。');
    return value;
  }
  function dayOf(value, zone = ZONE) {
    if (value == null || typeof value === 'boolean') fail('INVALID_DATE', '记录时间无效。');
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?: |$)/.test(value)) return calendar(value.slice(0, 10));
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) fail('INVALID_DATE', '记录时间无效。');
    let parts;
    try { parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date); }
    catch (_) { fail('INVALID_TIMEZONE', '记录使用的日期时区无效。'); }
    return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
  }
  function today(nowISO) { return dayOf(nowISO, ZONE); }
  function shiftDay(value, offset) {
    calendar(value);
    if (!Number.isSafeInteger(offset)) fail('INVALID_DATE', '日期偏移无效。');
    const result = new Date(value + 'T12:00:00Z'); result.setUTCDate(result.getUTCDate() + offset);
    if (!Number.isFinite(result.getTime())) fail('INVALID_DATE', '日期超出范围。');
    return result.toISOString().slice(0, 10);
  }
  function dayDifference(from, to) { return Math.round((Date.parse(calendar(to) + 'T00:00:00Z') - Date.parse(calendar(from) + 'T00:00:00Z')) / DAY_MS); }

  /* Policy Tree changes day at 12:00 Beijing time, not at midnight: the logical
     day YYYY-MM-DD covers [YYYY-MM-DD 12:00, (YYYY-MM-DD+1) 11:59:59]. Shifting
     the instant back twelve hours and reading the calendar date gives exactly
     that, and keeps the change in one place.
     Natural days (export filenames, display timestamps) keep using dayOf. */
  const NOON_SHIFT_MS = 12 * 60 * 60 * 1000;
  function businessDay(value, zone = ZONE) {
    if (value == null || typeof value === 'boolean') fail('INVALID_DATE', '记录时间无效。');
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return calendar(value);
    let date;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) date = new Date(value.replace(' ', 'T') + ':00+08:00');
    else date = new Date(value);
    if (!Number.isFinite(date.getTime())) fail('INVALID_DATE', '记录时间无效。');
    return dayOf(new Date(date.getTime() - NOON_SHIFT_MS), zone);
  }

  // Only the old midnight rule can have observed the current Beijing calendar
  // day before noon. Keep that day until the new clock catches up; never borrow
  // an arbitrary future day. Callers still check the actual instant for rollback.
  function effectiveDay(at, previousDay) {
    const logical = businessDay(at);
    return previousDay && previousDay > logical && previousDay === dayOf(at) ? previousDay : logical;
  }
  window.CvpClock = Object.freeze({ ZONE, DAY_MS, calendar, dayOf, today, shiftDay, dayDifference, businessDay, effectiveDay });
}());
