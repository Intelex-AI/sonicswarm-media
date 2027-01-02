/* SonicSwarm PWA — vanilla JS, no build step. */
(function () {
  'use strict';

  var LRC = window.LRC, I18N = window.I18N, Charts = window.Charts;
  var FEEDS = ['catalog', 'stats', 'growth_plan', 'pipeline_status'];
  var PLAYABLE = { released: 1, scheduled: 1, pending_approval: 1 };
  var COLORS = ['#7c5cff', '#19e6b4', '#ffb020', '#ff5c7a', '#4fc3f7'];

  // ---------- storage ----------
  function lsGet(k, d) {
    try { var v = localStorage.getItem('ss.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; }
  }
  function lsSet(k, v) { try { localStorage.setItem('ss.' + k, JSON.stringify(v)); } catch (e) { /* quota */ } }

  var DEFAULT_FEED_BASE = 'https://raw.githubusercontent.com/Intelex-AI/sonicswarm-media/main/feeds';

  // ---------- state ----------
  var params = new URLSearchParams(location.search);
  if (params.has('feed')) lsSet('feedBase', params.get('feed').trim().replace(/\/+$/, ''));
  var deviceLang = (navigator.language || 'en').toLowerCase().indexOf('ar') === 0 ? 'ar' : 'en';
  var savedFeedBase = lsGet('feedBase', null);
  var state = {
    lang: lsGet('lang', deviceLang),
    feedBase: savedFeedBase === null ? DEFAULT_FEED_BASE : savedFeedBase,
    feeds: {},
    source: 'demo',
    tab: 'player',
    current: null,       // track id
    queueIds: [],
    shuffle: lsGet('shuffle', false),
    repeat: lsGet('repeat', 'off'), // off | all | one
    favs: lsGet('favs', []),
    feedback: lsGet('feedback', []),
    filters: { genre: 'all', language: 'all', status: 'all', mood: 'all', fav: false },
    tier: 1,
    lrc: null,
    lrcActive: -1,
    sleepAt: 0,
    sleepEnd: false,
    sleepTimerId: 0
  };
  var audio = document.getElementById('audio');

  function $(id) { return document.getElementById(id); }
  function t(key, vars) {
    var s = (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.replace('{' + k + '}', vars[k]); });
    return s;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function locale() { return state.lang === 'ar' ? 'ar-EG' : 'en-GB'; }
  function fmtNum(n) { return n == null ? '—' : new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(n); }
  function fmtClock(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function cairo(iso, opts) {
    try {
      return new Intl.DateTimeFormat(locale(), Object.assign({ timeZone: 'Africa/Cairo' }, opts)).format(new Date(iso));
    } catch (e) { return String(iso); }
  }
  function cairoDateKey(date) {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
    return p; // YYYY-MM-DD
  }
  function titleOf(tr) {
    if (state.lang === 'ar' && tr.title_ar) return tr.title_ar;
    if (state.lang === 'en' && tr.title_en) return tr.title_en;
    return tr.title;
  }

  // ---------- data ----------
  function tracks() { return (state.feeds.catalog && state.feeds.catalog.tracks) || []; }
  function trackById(id) { return tracks().filter(function (x) { return x.id === id; })[0] || null; }
  function isPlayable(tr) { return !!PLAYABLE[tr.status]; }

  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      if (!j || j.schema_version !== 1) throw new Error('bad schema_version');
      return j;
    });
  }

  function loadFeeds(force) {
    var base = state.feedBase;
    var anyLive = false, anyCached = false;
    var jobs = FEEDS.map(function (name) {
      var fromSample = function () { return fetchJson('sample/' + name + '.json'); };
      if (!base) return fromSample().then(function (j) { state.feeds[name] = j; });
      return fetchJson(base + '/' + name + '.json').then(function (j) {
        anyLive = true; state.feeds[name] = j; lsSet('feed.' + name, j);
      }).catch(function () {
        var cached = lsGet('feed.' + name, null);
        if (cached) { anyCached = true; state.feeds[name] = cached; return; }
        return fromSample().then(function (j) { state.feeds[name] = j; });
      });
    });
    return Promise.all(jobs).then(function () {
      state.source = !base ? 'demo' : (anyLive ? 'live' : (anyCached ? 'cached' : 'demo'));
    });
  }

  // ---------- i18n / chrome ----------
  function applyLang() {
    var html = document.documentElement;
    html.lang = state.lang;
    html.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    document.querySelectorAll('[data-i18n-title]').forEach(function (el) { el.title = t(el.getAttribute('data-i18n-title')); });
    var badge = { demo: 'sourceDemo', live: 'sourceLive', cached: 'sourceCached' }[state.source];
    $('sourceBadge').textContent = t(badge);
    buildSleepSelect();
    renderNowPlaying();
    renderAll();
  }

  function setTab(name) {
    state.tab = name;
    document.querySelectorAll('.tab').forEach(function (el) { el.classList.toggle('active', el.id === 'tab-' + name); });
    document.querySelectorAll('.tabs button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === name); });
    renderAll();
    window.scrollTo(0, 0);
  }

  function renderAll() {
    if (state.tab === 'player') renderQueue();
    if (state.tab === 'library') renderLibrary();
    if (state.tab === 'growth') renderGrowth();
    if (state.tab === 'stats') renderStats();
  }

  // ---------- player ----------
  function playableList() { return tracks().filter(isPlayable); }

  function seedRng(str) {
    var h = 1779033703 ^ str.length;
    for (var i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
      return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
  }
  function drawWave() {
    var c = $('wave');
    var dpr = window.devicePixelRatio || 1;
    var w = c.clientWidth || 300, h = 64;
    c.width = w * dpr; c.height = h * dpr;
    var ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var tr = trackById(state.current);
    var bars = Math.floor(w / 5);
    var rng = seedRng(tr ? tr.id : 'idle');
    var prog = audio.duration ? audio.currentTime / audio.duration : 0;
    for (var i = 0; i < bars; i++) {
      var env = 0.35 + 0.65 * Math.abs(Math.sin(i / bars * Math.PI * 3 + 1));
      var v = Math.max(0.12, Math.min(1, rng() * 0.6 + env * 0.4));
      var bh = v * (h - 6);
      ctx.fillStyle = i / bars <= prog ? '#19e6b4' : '#ffffff30';
      ctx.fillRect(i * 5, (h - bh) / 2, 3, bh);
    }
  }

  function renderNowPlaying() {
    var tr = trackById(state.current);
    $('npTitle').textContent = tr ? titleOf(tr) : t('nothingPlaying');
    $('npSub').textContent = tr ? (tr.genre_cluster + ' • ' + tr.bpm + ' BPM • ' + tr.key) : t('pickTrack');
    $('npCover').src = tr ? tr.cover_url : 'icons/icon.svg';
    $('npCover').onerror = function () { this.onerror = null; this.src = 'icons/icon.svg'; };
    $('mini').classList.toggle('hidden', !tr);
    if (tr) {
      $('miniTitle').textContent = titleOf(tr);
      $('miniSub').textContent = tr.genre_cluster;
      $('miniCover').src = tr.cover_url;
      $('miniCover').onerror = function () { this.onerror = null; this.src = 'icons/icon.svg'; };
    }
    $('shuffleBtn').classList.toggle('on', state.shuffle);
    $('repeatBtn').classList.toggle('on', state.repeat !== 'off');
    $('repeatBtn').textContent = state.repeat === 'one' ? '⟲1' : '⟳';
    $('favBtn').classList.toggle('on', !!tr && state.favs.indexOf(tr.id) >= 0);
    if ($('npVideoBtn')) {
      $('npVideoBtn').classList.toggle('hidden', !(tr && (tr.video_url || tr.short_video_url)));
    }
    updatePlayIcon();
    drawWave();
    renderLyrics();
  }

  function updatePlayIcon() {
    var icon = audio.paused ? '▶' : '⏸';
    $('playBtn').textContent = icon;
    $('miniPlay').textContent = icon;
    $('playBtn').title = audio.paused ? t('play') : t('pause');
  }

  function playTrack(id, autoplay) {
    var tr = trackById(id);
    if (!tr || !isPlayable(tr)) return;
    state.current = id;
    state.queueIds = playableList().map(function (x) { return x.id; });
    $('audioMsg').classList.add('hidden');
    audio.src = tr.audio_url;
    state.lrc = null; state.lrcActive = -1;
    loadLyrics(tr);
    setMediaSession(tr);
    renderNowPlaying();
    renderQueue();
    if (autoplay !== false) audio.play().catch(function () { /* surfaced via error event */ });
  }

  function step(dir) {
    var ids = state.queueIds.length ? state.queueIds : playableList().map(function (x) { return x.id; });
    if (!ids.length) return;
    var idx = ids.indexOf(state.current);
    var nextId;
    if (state.shuffle && ids.length > 1) {
      do { nextId = ids[Math.floor(Math.random() * ids.length)]; } while (nextId === state.current);
    } else {
      var n = idx + dir;
      if (n >= ids.length) { if (state.repeat === 'all') n = 0; else return false; }
      if (n < 0) n = ids.length - 1;
      nextId = ids[n];
    }
    playTrack(nextId, true);
    return true;
  }

  function togglePlay() {
    if (!state.current) {
      var first = playableList()[0];
      if (first) playTrack(first.id, true);
      return;
    }
    if (audio.paused) audio.play().catch(function () {}); else audio.pause();
  }

  // ---------- lyrics ----------
  function loadLyrics(tr) {
    var el = $('lyrics');
    el.innerHTML = '<div class="muted">' + esc(t('loading')) + '</div>';
    var id = tr.id;
    fetch(tr.lrc_url).then(function (r) {
      if (!r.ok) throw new Error('lrc');
      return r.text();
    }).catch(function () {
      return tr.lyrics_preview || '';
    }).then(function (text) {
      if (state.current !== id) return;
      state.lrc = LRC.parseLrc(text);
      renderLyrics();
    });
  }

  function renderLyrics() {
    var el = $('lyrics');
    var lrc = state.lrc;
    $('lyricsTitle').textContent = lrc && !lrc.synced && lrc.lines.length ? t('untimedLyrics') : t('lyrics');
    if (!lrc || !lrc.lines.length) {
      el.innerHTML = '<div class="muted">' + esc(state.current ? t('noLyrics') : '') + '</div>';
      return;
    }
    el.innerHTML = lrc.lines.map(function (l, i) {
      var rtl = LRC.isArabic(l.text);
      return '<div class="lyr-line' + (l.text ? '' : ' empty') + '" data-i="' + i + '" dir="' + (rtl ? 'rtl' : 'ltr') + '" style="text-align:' + (rtl ? 'right' : 'left') + '">' + esc(l.text) + '</div>';
    }).join('');
    el.querySelectorAll('.lyr-line').forEach(function (d) {
      d.addEventListener('click', function () {
        var line = lrc.lines[+d.getAttribute('data-i')];
        if (lrc.synced && line.time !== null) audio.currentTime = line.time;
      });
    });
    state.lrcActive = -1;
    syncLyrics();
  }

  function syncLyrics() {
    var lrc = state.lrc;
    if (!lrc || !lrc.synced) return;
    var idx = LRC.activeIndex(lrc.lines, audio.currentTime);
    if (idx === state.lrcActive) return;
    var box = $('lyrics');
    var prev = box.querySelector('.lyr-line.active');
    if (prev) prev.classList.remove('active');
    state.lrcActive = idx;
    if (idx < 0) return;
    var cur = box.querySelector('.lyr-line[data-i="' + idx + '"]');
    if (cur) {
      cur.classList.add('active');
      box.scrollTop = cur.offsetTop - box.clientHeight / 2 + cur.clientHeight / 2;
    }
  }

  // ---------- sleep timer / feedback ----------
  function buildSleepSelect() {
    var sel = $('sleepSel');
    var cur = sel.value || 'off';
    var opts = [['off', t('sleepOff')], ['15', '15 ' + t('sleepMin')], ['30', '30 ' + t('sleepMin')], ['60', '60 ' + t('sleepMin')], ['end', t('sleepEnd')]];
    sel.innerHTML = opts.map(function (o) { return '<option value="' + o[0] + '">' + esc(o[1]) + '</option>'; }).join('');
    sel.value = cur;
  }
  function setSleep(v) {
    clearInterval(state.sleepTimerId);
    state.sleepAt = 0; state.sleepEnd = false;
    var chip = $('sleepLeft');
    chip.classList.add('hidden');
    if (v === 'off') return;
    if (v === 'end') { state.sleepEnd = true; chip.textContent = t('sleepEnd'); chip.classList.remove('hidden'); return; }
    state.sleepAt = Date.now() + parseInt(v, 10) * 60000;
    var tick = function () {
      var left = state.sleepAt - Date.now();
      if (left <= 0) {
        audio.pause(); clearInterval(state.sleepTimerId); state.sleepAt = 0;
        $('sleepSel').value = 'off'; chip.classList.add('hidden'); return;
      }
      chip.textContent = t('sleepActive') + ' ' + fmtClock(left / 1000);
      chip.classList.remove('hidden');
    };
    tick();
    state.sleepTimerId = setInterval(tick, 1000);
  }

  function sendFeedback(signal) {
    if (!state.current) return;
    state.feedback.push({ track_id: state.current, signal: signal, at: new Date().toISOString() });
    if (state.feedback.length > 500) state.feedback = state.feedback.slice(-500);
    lsSet('feedback', state.feedback);
    var m = $('fbMsg');
    m.textContent = t('feedbackSaved');
    m.classList.remove('hidden');
    setTimeout(function () { m.classList.add('hidden'); }, 2000);
  }

  function toggleFav(id) {
    var i = state.favs.indexOf(id);
    if (i >= 0) state.favs.splice(i, 1); else state.favs.push(id);
    lsSet('favs', state.favs);
    renderNowPlaying();
    if (state.tab === 'library') renderLibrary();
  }

  // ---------- media session ----------
  function setMediaSession(tr) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: titleOf(tr), artist: 'SonicSwarm', album: tr.genre_cluster,
        artwork: tr.cover_url ? [{ src: tr.cover_url, sizes: '512x512', type: 'image/jpeg' }] : []
      });
    } catch (e) { /* unsupported */ }
  }
  function initMediaSessionHandlers() {
    if (!('mediaSession' in navigator)) return;
    var set = function (action, fn) { try { navigator.mediaSession.setActionHandler(action, fn); } catch (e) { /* unsupported */ } };
    set('play', function () { audio.play().catch(function () {}); });
    set('pause', function () { audio.pause(); });
    set('previoustrack', function () { step(-1); });
    set('nexttrack', function () { step(1); });
    set('seekto', function (d) { if (d && typeof d.seekTime === 'number') audio.currentTime = d.seekTime; });
    set('seekbackward', function (d) { audio.currentTime = Math.max(0, audio.currentTime - ((d && d.seekOffset) || 10)); });
    set('seekforward', function (d) { audio.currentTime = Math.min(audio.duration || 1e9, audio.currentTime + ((d && d.seekOffset) || 10)); });
  }
  function updatePositionState() {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !isFinite(audio.duration)) return;
    try {
      navigator.mediaSession.setPositionState({ duration: audio.duration, playbackRate: audio.playbackRate, position: Math.min(audio.currentTime, audio.duration) });
    } catch (e) { /* ignore */ }
  }

  // ---------- queue / library ----------
  function statusChip(tr) {
    var map = { released: ['statusReleased', 'ok'], scheduled: ['statusScheduled', 'warnc'], pending_approval: ['statusPending', 'warnc'], failed_qa: ['statusFailed', 'bad'] };
    var m = map[tr.status] || [tr.status, ''];
    return '<span class="chip small ' + m[1] + '">' + esc(t(m[0])) + '</span>';
  }
  function trackRow(tr) {
    var playable = isPlayable(tr);
    return '<div class="track' + (tr.id === state.current ? ' current' : '') + (playable ? '' : ' disabled') + '" data-id="' + esc(tr.id) + '">' +
      '<img loading="lazy" alt="" src="' + esc(tr.cover_url) + '" onerror="this.onerror=null;this.src=\'icons/icon.svg\'">' +
      '<div class="meta"><strong dir="auto">' + esc(titleOf(tr)) + '</strong>' +
      '<small class="muted">' + esc(tr.genre_cluster) + ' • ' + tr.bpm + ' BPM • ' + fmtClock(tr.duration_sec) + '</small>' +
      '<div class="chips">' + statusChip(tr) + countdownChip(tr) + '</div></div>' +
      '<button class="icon-btn info-btn" aria-label="info" data-info="' + esc(tr.id) + '">ⓘ</button></div>';
  }
  function countdownChip(tr) {
    if (tr.status !== 'scheduled' || !tr.publish_at) return '';
    return '<span class="chip small" data-countdown="' + esc(tr.publish_at) + '"></span>';
  }
  function bindTrackList(root) {
    root.querySelectorAll('.track').forEach(function (row) {
      row.addEventListener('click', function (ev) {
        var info = ev.target.closest('[data-info]');
        var id = row.getAttribute('data-id');
        if (info) { showTrackDetail(id); return; }
        var tr = trackById(id);
        if (tr && isPlayable(tr)) { playTrack(id, true); setTab('player'); } else showTrackDetail(id);
      });
    });
    tickCountdowns();
  }
  function renderQueue() {
    var box = $('queueList');
    var list = playableList();
    box.innerHTML = list.length ? list.map(trackRow).join('') : '<p class="muted">' + esc(t('noTracks')) + '</p>';
    bindTrackList(box);
  }

  function moodOf(bpm) { return bpm < 90 ? 'chill' : (bpm <= 115 ? 'mid' : 'high'); }
  function filteredTracks() {
    var f = state.filters;
    return tracks().filter(function (tr) {
      return (f.genre === 'all' || tr.genre_cluster === f.genre) &&
        (f.language === 'all' || tr.language === f.language) &&
        (f.status === 'all' || tr.status === f.status) &&
        (f.mood === 'all' || moodOf(tr.bpm) === f.mood) &&
        (!f.fav || state.favs.indexOf(tr.id) >= 0);
    });
  }
  function chipGroup(label, key, options) {
    return '<div class="row-wrap"><span class="muted">' + esc(label) + '</span>' + options.map(function (o) {
      return '<button class="chip btn' + (state.filters[key] === o[0] ? ' active' : '') + '" data-filter="' + key + '" data-value="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
    }).join('') + '</div>';
  }
  function renderLibrary() {
    var root = $('tab-library');
    var genres = []; tracks().forEach(function (tr) { if (genres.indexOf(tr.genre_cluster) < 0) genres.push(tr.genre_cluster); });
    var html = chipGroup(t('genre'), 'genre', [['all', t('all')]].concat(genres.map(function (g) { return [g, g]; }))) +
      chipGroup(t('languageFilter'), 'language', [['all', t('all')], ['ar', t('langAr')], ['en', t('langEn')], ['mixed', t('langMixed')]]) +
      chipGroup(t('statusFilter'), 'status', [['all', t('all')], ['released', t('statusReleased')], ['scheduled', t('statusScheduled')], ['pending_approval', t('statusPending')], ['failed_qa', t('statusFailed')]]) +
      chipGroup(t('bpmMood'), 'mood', [['all', t('all')], ['chill', t('chill') + ' <90'], ['mid', t('mid') + ' 90–115'], ['high', t('high') + ' >115']]) +
      '<div class="row-wrap"><button class="chip btn' + (state.filters.fav ? ' active' : '') + '" id="favFilter">♥ ' + esc(t('favorites')) + '</button></div>';
    var list = filteredTracks();
    html += '<div class="list" id="libList">' + (list.length ? list.map(trackRow).join('') : '<p class="muted">' + esc(t('noTracks')) + '</p>') + '</div>';
    root.innerHTML = html;
    root.querySelectorAll('[data-filter]').forEach(function (b) {
      b.addEventListener('click', function () { state.filters[b.getAttribute('data-filter')] = b.getAttribute('data-value'); renderLibrary(); });
    });
    $('favFilter').addEventListener('click', function () { state.filters.fav = !state.filters.fav; renderLibrary(); });
    bindTrackList($('libList'));
  }

  function countdownText(iso) {
    var ms = new Date(iso).getTime() - Date.now();
    if (isNaN(ms)) return '';
    if (ms <= 0) return t('statusReleased');
    var s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return t('publishesIn') + ' ' + (d ? d + 'd ' : '') + h + 'h ' + m + 'm ' + sec + 's';
  }
  function tickCountdowns() {
    document.querySelectorAll('[data-countdown]').forEach(function (el) { el.textContent = countdownText(el.getAttribute('data-countdown')); });
  }

  function showModal(html) {
    $('modalBody').innerHTML = html;
    $('modal').classList.remove('hidden');
  }
  function closeModal() {
    var v = $('modalBody').querySelector('video');
    if (v) v.pause();
    $('modal').classList.add('hidden');
  }

  function showVideoModal(url, title) {
    if (!url) return;
    audio.pause();
    showModal('<h2 dir="auto">' + esc(title || '') + '</h2>' +
      '<video controls autoplay playsinline style="width:100%;max-height:70vh;border-radius:12px;background:#000" src="' + esc(url) + '"></video>');
  }

  function showTrackDetail(id) {
    var tr = trackById(id);
    if (!tr) return;
    var h = '<h2 dir="auto">' + esc(titleOf(tr)) + '</h2><div class="chips">' + statusChip(tr) + countdownChip(tr) +
      '<span class="chip small">' + esc(tr.genre_cluster) + '</span><span class="chip small">' + tr.bpm + ' ' + esc(t('bpm')) + '</span><span class="chip small">' + esc(tr.key) + '</span>' +
      '<span class="chip small">' + esc(tr.model_badge) + '</span></div>';
    if (!isPlayable(tr)) h += '<p class="warn">' + esc(t('notPlayable')) + '</p>';
    if (tr.qa_failures && tr.qa_failures.length) h += '<h3>' + esc(t('qaFailures')) + '</h3><ul>' + tr.qa_failures.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ul>';
    if (tr.metrics) {
      h += '<h3>' + esc(t('metrics')) + '</h3><div class="kpis"><div class="kpi"><small>' + esc(t('views')) + '</small><strong>' + fmtNum(tr.metrics.views) + '</strong></div>' +
        '<div class="kpi"><small>' + esc(t('avgViewed')) + '</small><strong>' + fmtNum(tr.metrics.avg_pct_viewed) + '%</strong></div>' +
        '<div class="kpi"><small>' + esc(t('ctr')) + '</small><strong>' + fmtNum(tr.metrics.ctr_pct) + '%</strong></div></div>';
    }
    if (tr.lyrics_preview) h += '<h3>' + esc(t('lyrics')) + '</h3><pre class="lyr-preview" dir="auto">' + esc(tr.lyrics_preview) + '</pre>';
    h += '<div class="row-wrap">';
    if (tr.video_url) h += '<button class="btn-primary" id="watchFullBtn">🎬 ' + esc(t('watchVideo')) + '</button>';
    if (tr.short_video_url) h += '<button class="chip btn" id="watchShortBtn">📱 ' + esc(t('watchShort')) + '</button>';
    if (tr.youtube_url) h += '<a class="chip btn" target="_blank" rel="noopener" href="' + esc(tr.youtube_url) + '">▶ ' + esc(t('openYoutube')) + '</a>';
    h += '</div>';
    showModal(h);
    if (tr.video_url) $('watchFullBtn').addEventListener('click', function () { showVideoModal(tr.video_url, titleOf(tr)); });
    if (tr.short_video_url) $('watchShortBtn').addEventListener('click', function () { showVideoModal(tr.short_video_url, titleOf(tr) + ' (Short)'); });
    tickCountdowns();
  }

  // ---------- growth ----------
  function ringHtml(label, m, tier) {
    var target = tier === 1 ? m.tier1_target : m.tier2_target;
    var pct = target ? Math.min(100, (m.current / target) * 100) : 0;
    return '<div class="ring-card"><div class="ring" style="--p:' + pct.toFixed(1) + '"><span>' + (target ? pct.toFixed(pct < 10 ? 1 : 0) + '%' : '—') + '</span></div>' +
      '<strong>' + esc(label) + '</strong><small>' + esc(t('current')) + ': ' + fmtNum(m.current) + '</small>' +
      '<small>' + esc(t('target')) + ': ' + (target == null ? '—' : fmtNum(target)) + '</small></div>';
  }
  function etaHtml(label, eta) {
    var body;
    if (!eta || !eta.date) body = '<span class="muted">' + esc(t('notEnoughData')) + '</span>';
    else body = '<strong>' + esc(cairo(eta.date + 'T12:00:00Z', { dateStyle: 'long' })) + '</strong> <span class="chip small warnc">' + esc(t('eta')) + '</span>' +
      '<div class="muted small">' + esc(t('basedOnDays', { n: eta.based_on_days })) + (eta.limiting_factor ? ' • ' + esc(t('limitedBy')) + ': ' + esc(eta.limiting_factor) : '') + '</div>';
    return '<div class="card"><small class="muted">' + esc(label) + '</small><div>' + body + '</div></div>';
  }
  function mixBar(mix) {
    var keys = Object.keys(mix || {});
    if (!keys.length) return '';
    var bar = '<div class="mixbar">' + keys.map(function (k, i) { return '<i style="width:' + (mix[k] * 100) + '%;background:' + COLORS[i % COLORS.length] + '"></i>'; }).join('') + '</div>';
    var legend = '<div class="legend">' + keys.map(function (k, i) { return '<span><i class="dot" style="background:' + COLORS[i % COLORS.length] + '"></i>' + esc(k) + ' ' + Math.round(mix[k] * 100) + '%</span>'; }).join('') + '</div>';
    return bar + legend;
  }
  function renderGrowth() {
    var g = state.feeds.growth_plan;
    var root = $('tab-growth');
    if (!g) { root.innerHTML = '<p class="muted">' + esc(t('loadError')) + '</p>'; return; }
    var order = g.phases.map(function (p) { return p.id; });
    var curIdx = order.indexOf(g.current_phase);
    var h = '';
    if (g.throttle && g.throttle.active) h += '<div class="card"><span class="chip warnc">⚠ ' + esc(t('throttle')) + '</span> ' + esc(g.throttle.reason || '') + '</div>';
    h += '<div class="card"><h3>' + esc(t('growthPhases')) + '</h3><div class="stepper">' + g.phases.map(function (p, i) {
      var st = p.status || (i < curIdx ? 'done' : (i === curIdx ? 'active' : 'upcoming'));
      return '<div class="step ' + st + '"><div class="node">' + (st === 'done' ? '✓' : i + 1) + '</div><div><strong>' + esc(p.name) + '</strong><p>' + esc(p.description) + '</p></div></div>';
    }).join('') + '</div></div>';
    var ms = g.milestones;
    h += '<div class="card"><h3>' + esc(t('milestones')) + '</h3><div class="seg"><button data-tier="1" class="' + (state.tier === 1 ? 'on' : '') + '">' + esc(t('tier')) + ' 1</button><button data-tier="2" class="' + (state.tier === 2 ? 'on' : '') + '">' + esc(t('tier')) + ' 2</button></div>' +
      '<div class="rings">' + ringHtml(t('subscribers'), ms.subscribers, state.tier) + ringHtml(t('watchHours'), ms.long_form_watch_hours_12mo, state.tier) +
      ringHtml(t('shortsViews'), ms.shorts_views_90d, state.tier) + ringHtml(t('uploads'), ms.uploads_90d, state.tier) + '</div></div>';
    h += etaHtml(t('etaTier1'), g.eta && g.eta.ypp_tier1) + etaHtml(t('etaTier2'), g.eta && g.eta.ypp_tier2);
    var gr = g.growth_rate_14d;
    h += '<div class="card"><h3>' + esc(t('growthRate')) + '</h3><div class="kpis"><div class="kpi"><small>' + esc(t('subsPerDay')) + '</small><strong>' + fmtNum(gr.subs_per_day) + '</strong></div>' +
      '<div class="kpi"><small>' + esc(t('hoursPerDay')) + '</small><strong>' + fmtNum(gr.watch_hours_per_day) + '</strong></div>' +
      '<div class="kpi"><small>' + esc(t('shortsPerDay')) + '</small><strong>' + fmtNum(gr.shorts_views_per_day) + '</strong></div></div></div>';
    // calendar: next 14 days in Africa/Cairo
    var now = Date.now(), end = now + 14 * 86400000;
    var cal = (g.calendar || []).filter(function (c) { var ms2 = new Date(c.publish_at_utc).getTime(); return ms2 >= now - 3600000 && ms2 <= end; })
      .sort(function (a, b) { return new Date(a.publish_at_utc) - new Date(b.publish_at_utc); });
    var kindKey = { long: 'kindLong', short: 'kindShort', compilation: 'kindCompilation' };
    var stKey = { scheduled: 'statusScheduled', pending_approval: 'statusPending', planned: 'statusPlanned' };
    h += '<div class="card"><h3>' + esc(t('calendar')) + '</h3>' + (cal.length ? cal.map(function (c) {
      return '<div class="cal-row"><div><strong dir="auto">' + esc(c.title) + '</strong><div class="chips"><span class="chip small">' + esc(t(kindKey[c.kind] || 'kindLong')) + '</span><span class="chip small">' + esc(t(stKey[c.status] || 'statusPlanned')) + '</span></div></div>' +
        '<div style="text-align:end">' + esc(cairo(c.publish_at_utc, { weekday: 'short', day: 'numeric', month: 'short' })) + '<br><span class="muted">' + esc(cairo(c.publish_at_utc, { hour: '2-digit', minute: '2-digit', hour12: false })) + '</span></div></div>';
    }).join('') : '<p class="muted">' + esc(t('noCalendar')) + '</p>') + '</div>';
    var sc = g.schedule;
    h += '<div class="card"><h3>' + esc(t('strategy')) + '</h3>' + ((g.strategy_notes || []).map(function (n) {
      return '<p><strong dir="auto">' + esc(n.title) + '</strong><br><span class="muted" dir="auto">' + esc(n.body) + '</span></p>';
    }).join('') || '<p class="muted">' + esc(t('noData')) + '</p>') +
      '<h3>' + esc(t('schedule')) + '</h3><div class="chips"><span class="chip small">' + esc(t('longPerWeek')) + ': ' + sc.long_per_week + '</span><span class="chip small">' + esc(t('shortsPerWeek')) + ': ' + sc.shorts_per_week + '</span>' +
      '<span class="chip small">' + esc(t('bpmWindow')) + ': ' + esc((sc.bpm_window || []).join('–')) + '</span></div>' +
      '<small class="muted">' + esc(t('genreMix')) + '</small>' + mixBar(sc.genre_mix) + '<small class="muted">' + esc(t('languageMix')) + '</small>' + mixBar(sc.language_mix) + '</div>';
    root.innerHTML = h;
    root.querySelectorAll('[data-tier]').forEach(function (b) {
      b.addEventListener('click', function () { state.tier = +b.getAttribute('data-tier'); renderGrowth(); });
    });
  }

  // ---------- stats ----------
  function meter(label, used, limit, suffix) {
    var pct = limit ? Math.min(100, (used / limit) * 100) : 0;
    return '<div class="meter"><div class="meter-head"><span>' + esc(label) + '</span><span>' + fmtNum(used) + ' / ' + fmtNum(limit) + (suffix || '') + '</span></div><div class="bar"><i class="' + (pct > 85 ? 'hot' : '') + '" style="width:' + pct.toFixed(1) + '%"></i></div></div>';
  }
  function kpi(label, value) { return '<div class="kpi"><small>' + esc(label) + '</small><strong>' + value + '</strong></div>'; }
  function renderStats() {
    var s = state.feeds.stats, p = state.feeds.pipeline_status;
    var root = $('tab-stats');
    if (!s || !p) { root.innerHTML = '<p class="muted">' + esc(t('loadError')) + '</p>'; return; }
    var c = s.channel;
    var h = '<div class="kpis">' + kpi(t('kpiViews'), fmtNum(c.total_views)) + kpi(t('kpiSubs'), fmtNum(c.subscribers)) + kpi(t('kpiHours'), fmtNum(c.watch_hours_total)) +
      kpi(t('kpiRetention'), fmtNum(c.avg_retention_pct) + '%') + kpi(t('kpiCtr'), fmtNum(c.avg_ctr_pct) + '%') + kpi(t('kpiTracks'), fmtNum(c.total_tracks_published)) + '</div>';
    h += '<div class="card"><h3>' + esc(t('chartViews')) + '</h3><canvas id="chViews" class="chart"></canvas><div class="legend"><span><i class="dot" style="background:#7c5cff"></i>' + esc(t('views')) + '</span><span><i class="dot" style="background:#19e6b4"></i>' + esc(t('kpiHours')) + '</span></div></div>';
    h += '<div class="card"><h3>' + esc(t('chartSubs')) + '</h3><canvas id="chSubs" class="chart"></canvas></div>';
    h += '<div class="card"><h3>' + esc(t('chartGenres')) + '</h3><canvas id="chGenres" class="chart"></canvas><div class="legend"><span><i class="dot" style="background:#7c5cff"></i>' + esc(t('retention')) + '</span><span><i class="dot" style="background:#ffb020"></i>' + esc(t('viewsPerVideo')) + '</span></div></div>';
    var k = p.kaggle, y = p.youtube_quota, sch = p.scheduler;
    h += '<div class="card"><h3>' + esc(t('health')) + '</h3><div class="chips">' +
      '<span class="chip small ' + (sch.paused ? 'warnc' : 'ok') + '">' + esc(sch.paused ? t('paused') : t('running')) + '</span>' +
      '<span class="chip small">' + esc(sch.auto_publish ? t('autoPublish') : t('manual')) + '</span>' +
      '<span class="chip small">' + esc(sch.dry_run ? t('dryRun') : t('live')) + '</span></div>' +
      meter(t('kaggle'), k.used_hours == null ? 0 : k.used_hours, k.weekly_quota_hours, ' h') +
      '<small class="muted">' + esc(k.remaining_hours == null ? '—' : fmtNum(k.remaining_hours)) + ' / ' + fmtNum(k.weekly_quota_hours) + ' h</small>' +
      meter(t('ytInsert'), y.videos_insert.used, y.videos_insert.limit) + meter(t('ytSearch'), y.search_list.used, y.search_list.limit) + meter(t('ytGeneral'), y.general_units.used, y.general_units.limit) +
      '<p class="muted">' + esc(t('quotaResets')) + ': ' + esc(cairo(y.reset_at_utc, { dateStyle: 'medium', timeStyle: 'short' })) + '</p>' +
      '<p>' + esc(t('lastBatch')) + ': <strong>' + esc(p.last_successful_batch_at ? cairo(p.last_successful_batch_at, { dateStyle: 'medium', timeStyle: 'short' }) : t('never')) + '</strong></p>' +
      '<p>' + esc(t('queueStatus')) + ': ' + esc(t('briefs')) + ' ' + p.queue.briefs_pending + ' • ' + esc(t('awaiting')) + ' ' + p.queue.awaiting_approval + ' • ' + esc(t('scheduledQ')) + ' ' + p.queue.scheduled + '</p>' +
      '<p>' + esc(t('complianceBlocks')) + ': <strong>' + p.compliance_blocks_7d + '</strong></p>' +
      ((p.recent_blocks || []).length ? '<h3>' + esc(t('recentBlocks')) + '</h3>' + p.recent_blocks.map(function (b) {
        return '<div class="cal-row"><span>' + esc(b.track_id) + ' — <span class="chip small bad">' + esc(b.reason) + '</span></span><span class="muted">' + esc(cairo(b.at, { dateStyle: 'short', timeStyle: 'short' })) + '</span></div>';
      }).join('') : '') + '</div>';
    root.innerHTML = h;
    var daily = s.daily || [];
    var labels = daily.map(function (d) { return d.date.slice(5); });
    Charts.line($('chViews'), { labels: labels, dual: true, emptyText: t('noData'), series: [
      { data: daily.map(function (d) { return d.views; }), color: '#7c5cff' }, { data: daily.map(function (d) { return d.watch_hours; }), color: '#19e6b4' }] });
    Charts.line($('chSubs'), { labels: labels, emptyText: t('noData'), series: [{ data: daily.map(function (d) { return d.subs_total; }), color: '#19e6b4' }] });
    var gp = s.genre_performance || [];
    Charts.bars($('chGenres'), { labels: gp.map(function (x) { return x.genre_cluster; }), emptyText: t('noData'), series: [
      { data: gp.map(function (x) { return x.avg_retention_pct; }), color: '#7c5cff' }, { data: gp.map(function (x) { return x.views_per_video; }), color: '#ffb020' }] });
  }

  // ---------- settings ----------
  function showSettings() {
    showModal('<h2>' + esc(t('settings')) + '</h2><p><label>' + esc(t('feedUrl')) + '<input id="feedInput" type="url" inputmode="url" dir="ltr" placeholder="https://raw.githubusercontent.com/OWNER/sonicswarm-media/main/feeds" value="' + esc(state.feedBase) + '"></label></p>' +
      '<p class="muted">' + esc(t('feedHint')) + '</p><p><button id="saveSettings" class="btn-primary">' + esc(t('save')) + '</button> <button id="demoSettings" class="chip btn">' + esc(t('useDemo')) + '</button></p>');
    $('saveSettings').addEventListener('click', function () { applyFeedBase($('feedInput').value); });
    $('demoSettings').addEventListener('click', function () { applyFeedBase(''); });
  }
  function applyFeedBase(v) {
    state.feedBase = String(v || '').trim().replace(/\/+$/, '');
    lsSet('feedBase', state.feedBase);
    closeModal();
    refresh();
  }

  function refresh() {
    return loadFeeds(true).then(applyLang).catch(function () {
      $('tab-' + state.tab).innerHTML = '<p class="warn">' + esc(t('loadError')) + '</p>';
    });
  }

  // ---------- wiring ----------
  function wire() {
    document.querySelectorAll('.tabs button').forEach(function (b) { b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); }); });
    $('refreshBtn').addEventListener('click', refresh);
    $('langBtn').addEventListener('click', function () { state.lang = state.lang === 'ar' ? 'en' : 'ar'; lsSet('lang', state.lang); applyLang(); });
    $('settingsBtn').addEventListener('click', showSettings);
    $('modalClose').addEventListener('click', closeModal);
    $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });
    $('playBtn').addEventListener('click', togglePlay);
    $('miniPlay').addEventListener('click', togglePlay);
    $('mini').addEventListener('click', function (e) { if (e.target.id !== 'miniPlay') setTab('player'); });
    $('nextBtn').addEventListener('click', function () { step(1); });
    $('prevBtn').addEventListener('click', function () { if (audio.currentTime > 3) audio.currentTime = 0; else step(-1); });
    $('shuffleBtn').addEventListener('click', function () { state.shuffle = !state.shuffle; lsSet('shuffle', state.shuffle); renderNowPlaying(); });
    $('repeatBtn').addEventListener('click', function () {
      state.repeat = state.repeat === 'off' ? 'all' : (state.repeat === 'all' ? 'one' : 'off'); lsSet('repeat', state.repeat); renderNowPlaying();
    });
    $('sleepSel').addEventListener('change', function (e) { setSleep(e.target.value); });
    $('favBtn').addEventListener('click', function () { if (state.current) toggleFav(state.current); });
    if ($('npVideoBtn')) {
      $('npVideoBtn').addEventListener('click', function () {
        var tr = trackById(state.current);
        if (tr) showVideoModal(tr.video_url || tr.short_video_url, titleOf(tr));
      });
    }
    document.querySelectorAll('[data-signal]').forEach(function (b) { b.addEventListener('click', function () { sendFeedback(b.getAttribute('data-signal')); }); });
    $('wave').addEventListener('click', function (e) {
      var r = this.getBoundingClientRect();
      var frac = (e.clientX - r.left) / r.width;
      if (audio.duration) audio.currentTime = Math.max(0, Math.min(1, frac)) * audio.duration;
    });
    window.addEventListener('resize', function () { drawWave(); if (state.tab === 'stats') renderStats(); });

    audio.addEventListener('play', updatePlayIcon);
    audio.addEventListener('pause', updatePlayIcon);
    audio.addEventListener('loadedmetadata', function () { $('tDur').textContent = fmtClock(audio.duration); updatePositionState(); });
    audio.addEventListener('timeupdate', function () {
      $('tCur').textContent = fmtClock(audio.currentTime);
      var frac = audio.duration ? audio.currentTime / audio.duration : 0;
      $('miniBar').style.width = (frac * 100).toFixed(1) + '%';
      drawWave();
      syncLyrics();
    });
    audio.addEventListener('error', function () { $('audioMsg').textContent = t('audioUnavailable'); $('audioMsg').classList.remove('hidden'); updatePlayIcon(); });
    audio.addEventListener('ended', function () {
      if (state.sleepEnd) { state.sleepEnd = false; $('sleepSel').value = 'off'; $('sleepLeft').classList.add('hidden'); return; }
      if (state.repeat === 'one') { audio.currentTime = 0; audio.play().catch(function () {}); return; }
      step(1);
    });
    initMediaSessionHandlers();
    setInterval(tickCountdowns, 1000);
  }

  function boot() {
    wire();
    refresh();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline shell optional */ });
    }
  }
  boot();
})();
