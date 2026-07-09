'use strict';
// Loads app.js into a node:vm sandbox with a stub DOM and stub faceapi so the
// app's top-level functions (similarityPercent, verdictFor, renderPairs, ...)
// become properties of the returned `app` context and can be tested without a
// browser. No dependencies — runs with `node --test`.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP_SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'app.js'), 'utf8');

function makeEl(id) {
  return {
    id,
    textContent: '',
    innerHTML: '',
    style: {},
    disabled: false,
    listeners: {},
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
    async click() {
      for (const fn of this.listeners.click || []) await fn();
    },
  };
}

// 2d context stub that records every method call and property assignment in
// order, so tests can assert on the draw sequence.
function makeCtx() {
  const calls = [];
  const target = { calls };
  const methods = [
    'clearRect', 'strokeRect', 'fillRect', 'fillText',
    'save', 'restore', 'translate', 'scale',
  ];
  for (const m of methods) {
    target[m] = (...args) => calls.push({ method: m, args });
  }
  return new Proxy(target, {
    set(t, prop, value) {
      calls.push({ set: prop, value });
      t[prop] = value;
      return true;
    },
  });
}

function createHarness({ failModels = false, cameraError = null, storedLang = null } = {}) {
  const calls = { pause: 0, play: 0, detectAllFaces: 0, getUserMedia: 0 };
  const els = {};
  const ids = [
    'status', 'results', 'models', 'title', 'subtitle',
    'startBtn', 'freezeBtn', 'stopBtn', 'langBtn',
  ];
  for (const id of ids) {
    els[id] = makeEl(id);
  }

  // localStorage stub backed by a plain object (seed via storedLang).
  const storage = {};
  if (storedLang !== null) storage.faceCheckLang = storedLang;
  const localStorage = {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
  };

  const video = {
    id: 'video',
    srcObject: null,
    videoWidth: 640,
    videoHeight: 480,
    pause() { calls.pause++; },
    play() { calls.play++; },
    // startCamera awaits `video.onloadedmetadata = res`; fire it immediately.
    set onloadedmetadata(fn) { fn(); },
  };
  els.video = video;

  const ctx2d = makeCtx();
  const overlay = { id: 'overlay', width: 0, height: 0, getContext: () => ctx2d };
  els.overlay = overlay;

  const stoppedTracks = [];
  const stream = {
    getTracks: () => [
      { stop() { stoppedTracks.push('video'); } },
    ],
  };

  let detections = [];
  const net = () => ({
    async loadFromUri() {
      if (failModels) throw new Error('model fetch failed');
    },
  });
  const faceapi = {
    nets: {
      tinyFaceDetector: net(),
      faceLandmark68Net: net(),
      faceRecognitionNet: net(),
    },
    TinyFaceDetectorOptions: function (opts) { Object.assign(this, opts); },
    euclideanDistance(a, b) {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
      return Math.sqrt(sum);
    },
    detectAllFaces() {
      calls.detectAllFaces++;
      return {
        withFaceLandmarks: () => ({
          withFaceDescriptors: async () => detections,
        }),
      };
    },
  };

  const rafQueue = [];
  const sandbox = {
    document: {
      getElementById: (id) => els[id],
      documentElement: { lang: 'en' },
    },
    localStorage,
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          calls.getUserMedia++;
          if (cameraError) throw new Error(cameraError);
          return stream;
        },
      },
    },
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    faceapi,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(APP_SRC, sandbox, { filename: 'app.js' });

  return {
    app: sandbox, // top-level function declarations from app.js live here
    els,
    video,
    overlay,
    ctx2d,
    faceapi,
    calls,
    rafQueue,
    stoppedTracks,
    storage, // backing object of the localStorage stub

    setDetections(d) { detections = d; },
    // Run one queued animation frame (returns false if none queued).
    async stepFrame() {
      const cb = rafQueue.shift();
      if (!cb) return false;
      await cb();
      return true;
    },
    // Drain pending microtasks/promises from async app code.
    async flush() {
      for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    },
  };
}

// Fake face-api detection result: 128-d descriptor + bounding box, plus
// optional 68-point landmarks ({ positions: [{x, y}, ...] }).
function makeDetection(descriptor, box = { x: 10, y: 40, width: 100, height: 100 }, landmarks = null) {
  const det = { descriptor, detection: { box } };
  if (landmarks) det.landmarks = landmarks;
  return det;
}

// 68 landmark points evenly spaced on a circle — a valid input for
// normalizeLandmarks (distinct eye centers, nonzero scale).
function circleLandmarks({ cx = 100, cy = 100, r = 50, rotate = 0 } = {}) {
  const positions = [];
  for (let i = 0; i < 68; i++) {
    const a = (2 * Math.PI * i) / 68 + rotate;
    positions.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return { positions };
}

// Copy of landmarks with the mouth (points 48–67) perturbed by ±d in x,
// half each way, so the global centroid is unchanged and the difference
// stays concentrated in the mouth region.
function perturbMouth(landmarks, d) {
  const positions = landmarks.positions.map((p, i) => {
    if (i >= 48 && i < 58) return { x: p.x + d, y: p.y };
    if (i >= 58 && i < 68) return { x: p.x - d, y: p.y };
    return { ...p };
  });
  return { positions };
}

// Descriptor pair at an exact euclidean distance apart.
function descriptorPair(distance) {
  const a = new Array(128).fill(0);
  const b = new Array(128).fill(0);
  b[0] = distance;
  return [a, b];
}

module.exports = { createHarness, makeDetection, descriptorPair, circleLandmarks, perturbMouth };
