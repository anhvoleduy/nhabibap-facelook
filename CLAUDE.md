# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Static browser app: webcam face similarity checker. Detects faces live via face-api.js, computes pairwise similarity between all detected faces, renders results with bars/verdicts. No build system, no package manager — plain HTML/CSS/JS. Tests use Node's built-in runner only (no dependencies).

## Running

Serve over HTTP (webcam `getUserMedia` requires a secure context; `file://` won't work):

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Testing

```bash
node --test tests/*.test.js
```

Zero-dependency: Node's built-in `node:test` runner (Node 18+). Do NOT add npm packages or a package.json for testing.

- `tests/helpers/harness.js` — loads `app.js` into a `node:vm` sandbox with a stub DOM, stub `faceapi`, recorded canvas context, and a manually-stepped `requestAnimationFrame` queue. `app.js`'s top-level `function` declarations become properties of the returned `app` context (e.g. `h.app.similarityPercent(...)`). `let`/`const` state (`running`, `frozen`) is not reachable — test it through behavior (button clicks, `stepFrame()`).
- `tests/logic.test.js` — pure functions: `similarityPercent`, `verdictFor`, `barColor` (boundary values).
- `tests/render.test.js` — `renderPairs` HTML/status output (incl. frozen-only region details block), `drawDetections` canvas call sequence (incl. the mirror-flip `scale(-1, 1)`).
- `tests/landmarks.test.js` — `normalizeLandmarks` pose invariance, `compareRegions` per-region distances (`circleLandmarks`/`perturbMouth` harness helpers), `regionVerdict` boundaries.
- `tests/controls.test.js` — lifecycle: model load success/failure, start/freeze/stop buttons, frozen-loop skip, loop halt on stop.
- `tests/i18n.test.js` — language default/persistence (`storedLang` harness option seeds the localStorage stub), EN↔VI toggle, translated statuses/verdicts/labels, re-render on switch while frozen.

**Whenever you change `app.js` (or move logic elsewhere), update or add tests in the same change**: new function → new test cases; changed threshold/format/status text → update the assertions; new DOM element or `faceapi` API usage → extend the harness stubs. Run the suite before considering the change done.

## Architecture

Three pieces:

- `index.html` — all markup and CSS (dark theme via CSS custom properties in `:root`). Loads `lib/face-api.min.js` then `app.js` as plain scripts (no modules).
- `app.js` — all logic. Flow: `loadModels()` → user clicks Start → `startCamera()` → `detectLoop()` runs per animation frame: TinyFaceDetector detection → 68-point landmarks → 128-d descriptors → draw boxes on `#overlay` canvas → render pairwise similarity rows.
- `models/` — pre-downloaded face-api.js weight files (manifests + shards), loaded via `loadFromUri('models')`. Three nets: TinyFaceDetector, FaceLandmark68Net, FaceRecognitionNet.

Key details:

- Similarity = euclidean distance between 128-d descriptors, mapped linearly from [0, `MAX_DIST`=1.0] to [100%, 0%]. Distance < 0.4 = "likely same person", < 0.6 (`SAME_PERSON_DIST`) = "very similar" — standard face-api.js thresholds.
- Video and overlay canvas are mirrored with CSS `transform: scaleX(-1)`; text drawn on the canvas must be flipped back (see `drawDetections`).
- `faceapi` is a global from the vendored `lib/face-api.min.js` — do not add imports/modules without restructuring the script loading.
- Freeze button pauses the video and skips detection (`frozen` flag) but keeps the loop alive; Stop tears down the media stream. While frozen, each pair row also shows a per-region breakdown (face shape / eyebrows / nose / eyes / mouth) from the 68-point landmarks: `normalizeLandmarks` (translate centroid to origin, rotate eye line horizontal, scale mean radius to 1) → `compareRegions` (mean per-point distance over `LANDMARK_REGIONS`) → `regionVerdict` (similar < `REGION_SAME_DIST`=0.08, different ≥ `REGION_DIFF_DIST`=0.15).
- i18n: all user-facing strings live in the `I18N` dict (en/vi) in `app.js`; look up via `t(key, ...args)`. `setStatus(key, ...args)` records the last status so `applyLanguage()` can re-render it on switch (plus redraws results via `lastDetections` when running). Language persists in localStorage under `faceCheckLang`; default English. Never hardcode UI text — add a key to both locales.
