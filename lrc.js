/* SonicSwarm LRC parser (UMD: browser global `LRC`, Node module). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LRC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TIME_TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  var META_TAG = /^\[([A-Za-z#][A-Za-z0-9_#-]*):(.*)\]$/;
  var ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
  var LATIN = /[A-Za-z]/g;

  /** True when the line is mostly Arabic-script letters. */
  function isArabic(text) {
    var ar = (String(text || '').match(ARABIC) || []).length;
    if (ar === 0) return false;
    var la = (String(text || '').match(LATIN) || []).length;
    return ar >= la;
  }

  /**
   * Parse LRC text.
   * Returns { lines: [{time:number|null, text:string}], meta:{}, synced:boolean }.
   * - Timed lines are sorted by time; multiple stamps per line are expanded.
   * - Metadata tags such as [ar:..] [ti:..] [offset:..] land in `meta`.
   * - Without any timestamp the non-empty lines are returned untimed.
   */
  function parseLrc(input) {
    var meta = {};
    var timed = [];
    var untimed = [];
    var raw = String(input == null ? '' : input).replace(/^\uFEFF/, '').split(/\r?\n/);
    for (var i = 0; i < raw.length; i++) {
      var line = raw[i].trim();
      if (!line) continue;
      var m = META_TAG.exec(line);
      if (m && !/^\d/.test(m[1])) {
        meta[m[1].toLowerCase()] = m[2].trim();
        continue;
      }
      var stamps = [];
      var match;
      TIME_TAG.lastIndex = 0;
      while ((match = TIME_TAG.exec(line)) !== null) {
        var frac = match[3] ? parseFloat('0.' + match[3]) : 0;
        stamps.push(parseInt(match[1], 10) * 60 + parseInt(match[2], 10) + frac);
      }
      var text = line.replace(TIME_TAG, '').trim();
      if (stamps.length) {
        for (var s = 0; s < stamps.length; s++) timed.push({ time: stamps[s], text: text });
      } else {
        untimed.push({ time: null, text: text });
      }
    }
    var offset = parseInt(meta.offset, 10);
    if (timed.length) {
      if (!isNaN(offset)) {
        for (var k = 0; k < timed.length; k++) timed[k].time = Math.max(0, timed[k].time - offset / 1000);
      }
      timed.sort(function (a, b) { return a.time - b.time; });
      return { lines: timed, meta: meta, synced: true };
    }
    return { lines: untimed, meta: meta, synced: false };
  }

  /** Index of the last line whose time <= position (seconds); -1 before the first line. */
  function activeIndex(lines, position) {
    var lo = 0, hi = lines.length - 1, ans = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (lines[mid].time !== null && lines[mid].time <= position) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return ans;
  }

  return { parseLrc: parseLrc, activeIndex: activeIndex, isArabic: isArabic };
});
