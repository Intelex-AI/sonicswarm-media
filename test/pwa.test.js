'use strict';
// Dependency-free sanity tests: node web_pwa/test/pwa.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseLrc, activeIndex, isArabic } = require('../lrc.js');
const root = path.join(__dirname, '..');

// timed + metadata + multi-stamp + offset
let r = parseLrc('[ar:Artist]\n[ti:Song]\n[00:12.50]Line B\n[00:05.00]Line A\n[00:30.00][01:00.00]Chorus\n');
assert.strictEqual(r.synced, true);
assert.strictEqual(r.meta.ar, 'Artist');
assert.strictEqual(r.meta.ti, 'Song');
assert.deepStrictEqual(r.lines.map(l => l.text), ['Line A', 'Line B', 'Chorus', 'Chorus']);
assert.strictEqual(r.lines[1].time, 12.5);
assert.strictEqual(r.lines[3].time, 60);
assert.strictEqual(activeIndex(r.lines, 0), -1);
assert.strictEqual(activeIndex(r.lines, 5), 0);
assert.strictEqual(activeIndex(r.lines, 29.9), 1);
assert.strictEqual(activeIndex(r.lines, 999), 3);

// untimed
r = parseLrc('[Chorus]\nلَيْل القاهرة\nHello world\n');
assert.strictEqual(r.synced, false);
assert.strictEqual(r.lines.length, 3);
assert.strictEqual(r.lines[0].time, null);

// Arabic detection + short fraction + offset
assert.strictEqual(isArabic('قلبي مسافر'), true);
assert.strictEqual(isArabic('Take me home'), false);
assert.strictEqual(isArabic('SAFAR قلبي مسافر في الليل'), true);
r = parseLrc('[offset:500]\n[00:01.5]x\n');
assert.strictEqual(r.lines[0].time, 1.0);
assert.deepStrictEqual(parseLrc('').lines, []);

// i18n parity + every t('key') used in app.js exists
const I18N = (() => { global.self = global; require('../i18n.js'); return global.I18N; })();
assert.deepStrictEqual(Object.keys(I18N.en).sort(), Object.keys(I18N.ar).sort(), 'en/ar keys must match');
const src = fs.readFileSync(path.join(root, 'app.js'), 'utf8') + fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const used = new Set();
for (const m of src.matchAll(/\bt\('([A-Za-z0-9_]+)'/g)) used.add(m[1]);
for (const m of src.matchAll(/data-i18n(?:-title)?="([A-Za-z0-9_]+)"/g)) used.add(m[1]);
for (const m of src.matchAll(/\['(status[A-Za-z]+|kind[A-Za-z]+)'/g)) used.add(m[1]);
const missing = [...used].filter(k => !(k in I18N.en));
assert.deepStrictEqual(missing, [], 'missing i18n keys: ' + missing.join(','));

// bundled samples parse and carry schema_version 1
for (const f of ['catalog', 'stats', 'growth_plan', 'pipeline_status']) {
  const j = JSON.parse(fs.readFileSync(path.join(root, 'sample', f + '.json'), 'utf8'));
  assert.strictEqual(j.schema_version, 1, f);
}
// samples stay in sync with the contract
const contract = path.join(root, '..', 'schemas', 'samples');
if (fs.existsSync(contract)) {
  for (const f of ['catalog', 'stats', 'growth_plan', 'pipeline_status']) {
    assert.deepStrictEqual(
      JSON.parse(fs.readFileSync(path.join(root, 'sample', f + '.json'), 'utf8')),
      JSON.parse(fs.readFileSync(path.join(contract, f + '.json'), 'utf8')), 'drift in ' + f);
  }
}
console.log('pwa tests: OK');
