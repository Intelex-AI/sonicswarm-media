# SonicSwarm Web PWA

Plain HTML/CSS/vanilla-JS companion to the Flutter app — no build step, no npm dependencies.
It plays the channel's **own generated MP3s** (never YouTube audio) and renders the same four feeds:

| Tab | What it shows |
|---|---|
| Player | Album art, waveform seek bar, play/pause/prev/next/shuffle/repeat, sleep timer, synced LRC lyrics (RTL per line), local like/dislike/more/less-like feedback, Media Session (lock-screen / Bluetooth controls) |
| Library | Filter by genre, language, status, BPM mood, favorites; live Cairo-time countdown for scheduled tracks; detail sheet with metrics / QA failures / YouTube link |
| Growth | Phase stepper, YPP progress rings (tier 1/2 switch), ETA cards (labelled *Estimate*), 14-day Cairo-time publish calendar, strategy notes, schedule mix bars |
| Stats | KPI cards, dependency-free canvas charts (views + watch hours, subscribers, genre clusters), system-health meters |

## Run

```powershell
cd sonicswarm-engine\web_pwa
python -m http.server 8080      # any static server works; service workers need http(s)://localhost
```

Open `http://localhost:8080`. With no feed configured the bundled `sample/*.json` (copies of `../schemas/samples`) are used (**Demo data** badge).

## Feeds

* Settings (⚙) → *Feed base URL*, e.g. `https://raw.githubusercontent.com/OWNER/sonicswarm-media/main/feeds`
* or `?feed=<baseUrl>` once; it is persisted in `localStorage`.
* Fetches `<base>/catalog.json`, `stats.json`, `growth_plan.json`, `pipeline_status.json` (`schema_version` must be `1`).
* Last good feeds are cached in `localStorage` and by the service worker, so the app shell and data open offline.
* The web app only supports **public** feeds (no PAT handling in the browser). Private media + remote control are Android-app features.

## Language

AR / EN toggle (ع/E) switches `<html dir>` between `rtl` / `ltr`; defaults to the browser language. Lyric lines are direction-detected per line.

## Files

`index.html`, `styles.css`, `app.js` (UI/state), `lrc.js` (parser, also Node-importable), `charts.js` (canvas line/bar helper), `i18n.js`, `sw.js`, `manifest.webmanifest`, `icons/`, `sample/`, `tools/make_icons.py` (stdlib-only PNG generator).

## Tests

```powershell
node --check app.js; node --check lrc.js; node --check charts.js; node --check i18n.js; node --check sw.js
node test\pwa.test.js
```

The test checks the LRC parser, AR/EN key parity (and that every key used in the UI exists), and that `sample/` equals `../schemas/samples`.
