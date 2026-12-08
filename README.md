# Last Drop

**Follow it to the last drop.**

A free blood trail and hunting-property app for deer hunters. Web app and Android app, no account, no
subscription. Everything stays on your phone.

## What it does

- **Blood Cam.** Live camera filter that isolates red so blood specks jump out (blue, gray or muted-color
  view), circles red clusters, vibrates and shows **Blood detected!**, and drops a blood marker at your GPS
  with one tap. Sensitivity slider, dried-blood mode for dark blood, flashlight toggle.
- **GPS tracking on OpenStreetMap.** Start tracking a deer and your path records as you walk. Blood,
  shot spot, last seen, bed and recovered markers, with a note on what the blood looked like.
  OpenStreetMap, topo and satellite map styles; viewed tiles are kept for no-signal use.
- **Your property.** Stands, deer trails (drawn as lines), food plots (drawn as zones with acreage and
  crop), and sign: rubs, scrapes, bedding, crossings, water, trail cameras, access.
- **Range finder and direction.** Distance and compass bearing from any stand to any spot you tap, or to
  yourself as you walk to where the deer stood. Range rings around stands. A compass arrow guides you to
  any marker, stand or the last blood. Log the result as the shot for a deer.
- **Season log.** Every deer in every season with its own track, marks, weapon, hit, stand and outcome.
  Season totals, GPX export per deer, full backup and restore.

It is a color filter, not a blood test: red leaves, berries and red clay light up too. For a deer you
can't find, call a tracking dog.

## Install

- **Web:** [jbecher728.github.io/Harbor/last-drop](https://jbecher728.github.io/Harbor/last-drop/) → *Use it in your browser*.
- **Android:** **[Download the newest Last Drop APK](https://github.com/jbecher728/Last-Drop/releases/latest/download/LastDrop.apk)**
  (always the latest). Open it on your phone and allow installs from your browser if asked.

## How it's built

`web/` is the whole app: plain HTML, CSS and JavaScript, [Leaflet](https://leafletjs.com) (BSD-2) for the
map, WebGL for the camera filter. `android/` is a small Kotlin wrapper that ships `web/` inside the APK and
serves it from a secure local origin, adding file saving, the back button and keep-screen-on.

Every push to `main` that touches either builds a signed APK with GitHub Actions and publishes it as a
release. The web app is hosted on Harbor at `last-drop/app/`; copy `web/` there when it changes.
