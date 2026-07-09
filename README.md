# Facelook — Webcam Face Similarity Checker

Static browser app that detects faces live from your webcam using [face-api.js](https://github.com/justadanceclub/face-api.js), computes pairwise similarity between all detected faces, and renders results with similarity bars and verdicts.

No build system, no package manager — plain HTML/CSS/JS.

## Requirements

- A modern browser with webcam access
- Python 3 (or any static HTTP server)
- Node.js 18+ (only for running tests)

## Getting Started

The app must be served over HTTP — webcam access (`getUserMedia`) requires a secure context, so opening `index.html` via `file://` won't work.

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000> in your browser.

Any other static server works too, e.g.:

```bash
npx serve .
```

## Usage

1. Wait for the models to load (status shown on the page).
2. Click **Start** and allow webcam access.
3. Faces are detected live; when two or more faces are visible, pairwise similarity is shown with bars and verdicts.
4. Click **Freeze** to pause the video — while frozen, each pair also shows a per-region breakdown (face shape / eyebrows / nose / eyes / mouth).
5. Click **Stop** to tear down the camera stream.

Language can be toggled between English and Vietnamese; the choice persists in localStorage.

## Testing

Zero-dependency tests using Node's built-in test runner:

```bash
node --test tests/*.test.js
```

## Project Structure

- `index.html` — all markup and CSS (dark theme)
- `app.js` — all logic: model loading, detection loop, similarity computation, rendering, i18n
- `lib/face-api.min.js` — vendored face-api.js
- `models/` — pre-downloaded face-api.js weights (TinyFaceDetector, FaceLandmark68Net, FaceRecognitionNet)
- `tests/` — Node test suite with a VM-sandboxed harness (stub DOM, stub `faceapi`)
