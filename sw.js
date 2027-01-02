/* SonicSwarm service worker: cache-first app shell, network-first JSON feeds (last good copy cached). */
'use strict';
var SHELL = 'sonicswarm-shell-v1';
var FEEDS = 'sonicswarm-feeds-v1';
var SHELL_FILES = [
  './', 'index.html', 'styles.css', 'app.js', 'lrc.js', 'charts.js', 'i18n.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'sample/catalog.json', 'sample/stats.json', 'sample/growth_plan.json', 'sample/pipeline_status.json'
];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(SHELL).then(function (c) {
    return Promise.all(SHELL_FILES.map(function (f) { return c.add(f).catch(function () { /* optional asset */ }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== SHELL && k !== FEEDS; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function isFeed(url) { return /\.json(\?|$)/.test(url.pathname) && !/manifest/.test(url.pathname); }

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (/\.(mp3|m4a|ogg|wav)$/i.test(url.pathname) || req.headers.has('range')) return; // never cache audio
  if (isFeed(url)) {
    event.respondWith(fetch(req).then(function (res) {
      if (res.ok) { var copy = res.clone(); caches.open(FEEDS).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () { return caches.match(req).then(function (hit) { return hit || Response.error(); }); }));
    return;
  }
  if (url.origin === self.location.origin) {
    event.respondWith(caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        if (res.ok) { var copy = res.clone(); caches.open(SHELL).then(function (c) { c.put(req, copy); }); }
        return res;
      });
    }));
  }
});
