/* Tiny dependency-free canvas chart helper: line (optionally dual-axis) and grouped bar charts. */
(function (root) {
  'use strict';

  var GRID = 'rgba(255,255,255,0.08)';
  var TEXT = 'rgba(255,255,255,0.6)';

  function setup(canvas) {
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth || canvas.parentNode.clientWidth || 300;
    var h = canvas.clientHeight || 180;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = '11px system-ui, sans-serif';
    return { ctx: ctx, w: w, h: h };
  }

  function range(values, floorZero) {
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    if (floorZero) min = Math.min(0, min);
    if (max === min) max = min + 1;
    return { min: min, max: max };
  }

  function fmt(n) {
    if (Math.abs(n) >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return Math.abs(n) < 10 && n % 1 !== 0 ? n.toFixed(1) : String(Math.round(n));
  }

  function empty(ctx, w, h, msg) {
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'center';
    ctx.fillText(msg || '—', w / 2, h / 2);
  }

  /**
   * opts: { labels:[], series:[{data:[], color, label}], dual:bool, emptyText }
   * With dual=true series[0] uses the left axis, series[1] the right axis.
   */
  function line(canvas, opts) {
    var s = setup(canvas), ctx = s.ctx, w = s.w, h = s.h;
    var series = (opts.series || []).filter(function (x) { return x.data && x.data.length; });
    if (!series.length) return empty(ctx, w, h, opts.emptyText);
    var padL = 34, padR = opts.dual ? 34 : 10, padT = 10, padB = 22;
    var cw = w - padL - padR, ch = h - padT - padB;
    var n = Math.max.apply(null, series.map(function (x) { return x.data.length; }));
    var ranges = series.map(function (x, i) {
      if (opts.dual) return range(x.data, true);
      return null;
    });
    var shared = opts.dual ? null : range([].concat.apply([], series.map(function (x) { return x.data; })), true);
    ctx.strokeStyle = GRID; ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = padT + (ch * g) / 4;
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(w - padR, gy); ctx.stroke();
      var r0 = opts.dual ? ranges[0] : shared;
      ctx.fillStyle = TEXT; ctx.textAlign = 'right';
      ctx.fillText(fmt(r0.max - ((r0.max - r0.min) * g) / 4), padL - 4, gy + 4);
      if (opts.dual && ranges[1]) {
        ctx.textAlign = 'left';
        ctx.fillText(fmt(ranges[1].max - ((ranges[1].max - ranges[1].min) * g) / 4), w - padR + 4, gy + 4);
      }
    }
    var xAt = function (i) { return padL + (n === 1 ? cw / 2 : (cw * i) / (n - 1)); };
    series.forEach(function (ser, si) {
      var r = opts.dual ? ranges[si] : shared;
      var yAt = function (v) { return padT + ch - ((v - r.min) / (r.max - r.min)) * ch; };
      ctx.strokeStyle = ser.color; ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
      ctx.beginPath();
      ser.data.forEach(function (v, i) { if (i === 0) ctx.moveTo(xAt(i), yAt(v)); else ctx.lineTo(xAt(i), yAt(v)); });
      ctx.stroke();
      ctx.fillStyle = ser.color;
      ser.data.forEach(function (v, i) { ctx.beginPath(); ctx.arc(xAt(i), yAt(v), 2.6, 0, Math.PI * 2); ctx.fill(); });
    });
    var labels = opts.labels || [];
    ctx.fillStyle = TEXT; ctx.textAlign = 'center';
    var step = Math.max(1, Math.ceil(labels.length / 6));
    labels.forEach(function (l, i) { if (i % step === 0) ctx.fillText(l, xAt(i), h - 6); });
  }

  /** opts: { labels:[], series:[{data:[], color, label}], emptyText } */
  function bars(canvas, opts) {
    var s = setup(canvas), ctx = s.ctx, w = s.w, h = s.h;
    var series = opts.series || [];
    var labels = opts.labels || [];
    if (!series.length || !labels.length) return empty(ctx, w, h, opts.emptyText);
    var padL = 34, padR = 8, padT = 10, padB = 34;
    var cw = w - padL - padR, ch = h - padT - padB;
    var r = range([].concat.apply([], series.map(function (x) { return x.data; })), true);
    ctx.strokeStyle = GRID; ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = padT + (ch * g) / 4;
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(w - padR, gy); ctx.stroke();
      ctx.fillStyle = TEXT; ctx.textAlign = 'right';
      ctx.fillText(fmt(r.max - ((r.max - r.min) * g) / 4), padL - 4, gy + 4);
    }
    var groupW = cw / labels.length;
    var barW = Math.min(28, (groupW * 0.7) / series.length);
    labels.forEach(function (label, i) {
      var gx = padL + groupW * i + (groupW - barW * series.length) / 2;
      series.forEach(function (ser, si) {
        var v = ser.data[i] || 0;
        var bh = ((v - r.min) / (r.max - r.min)) * ch;
        ctx.fillStyle = ser.color;
        ctx.fillRect(gx + barW * si, padT + ch - bh, barW - 2, bh);
      });
      ctx.fillStyle = TEXT; ctx.textAlign = 'center';
      var short = label.length > 12 ? label.slice(0, 11) + '…' : label;
      ctx.fillText(short, padL + groupW * i + groupW / 2, h - 16);
    });
  }

  root.Charts = { line: line, bars: bars };
})(typeof self !== 'undefined' ? self : this);
