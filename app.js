const video = document.getElementById('video');
const overlay = document.getElementById('overlay');
const statusEl = document.getElementById('status');
const resultsEl = document.getElementById('results');
const modelsEl = document.getElementById('models');
const titleEl = document.getElementById('title');
const subtitleEl = document.getElementById('subtitle');
const startBtn = document.getElementById('startBtn');
const freezeBtn = document.getElementById('freezeBtn');
const stopBtn = document.getElementById('stopBtn');
const langBtn = document.getElementById('langBtn');

const COLORS = ['#4f8ef7', '#e6b23a', '#34c77b', '#e05555', '#b06ef7', '#4fd0e0'];

// Euclidean distance between face descriptors: ~0 identical, >=0.6 usually
// different people. Map [0, MAX_DIST] linearly onto [100%, 0%].
const MAX_DIST = 1.0;
const SAME_PERSON_DIST = 0.6;

// 68-point landmark index ranges per facial region (face-api.js layout).
const LANDMARK_REGIONS = [
  { key: 'regionFaceShape', start: 0, end: 17 },
  { key: 'regionEyebrows', start: 17, end: 27 },
  { key: 'regionNose', start: 27, end: 36 },
  { key: 'regionEyes', start: 36, end: 48 },
  { key: 'regionMouth', start: 48, end: 68 },
];
// Mean per-point distance between two normalized landmark sets: below
// REGION_SAME_DIST a region reads as similar, above REGION_DIFF_DIST different.
const REGION_SAME_DIST = 0.08;
const REGION_DIFF_DIST = 0.15;

const LANG_KEY = 'faceCheckLang';

const I18N = {
  en: {
    title: 'Face Similarity Check',
    subtitle: 'Show two or more faces to the webcam — live pairwise similarity below.',
    startCamera: 'Start camera',
    freeze: 'Freeze',
    resume: 'Resume',
    stopCamera: 'Stop camera',
    langButton: 'Tiếng Việt',
    faceLabel: (n) => `Face ${n}`,
    statusLoading: 'Loading models…',
    statusModelsLoaded: 'Models loaded. Click "Start camera".',
    statusModelsFailed: (msg) => `Failed to load models: ${msg}`,
    statusDetecting: 'Detecting faces…',
    statusFrozen: 'Frozen — results locked.',
    statusStopped: 'Camera stopped. Click "Start camera" to resume.',
    statusCameraError: (msg) => `Camera error: ${msg}`,
    statusNoFaces: 'No faces detected.',
    statusOneFace: '1 face detected — need at least 2 to compare.',
    statusFaceCount: (n) => `${n} faces detected.`,
    verdictSame: 'Likely same person',
    verdictVerySimilar: 'Very similar',
    verdictSomewhat: 'Somewhat similar',
    verdictDifferent: 'Different',
    detailsTitle: 'Feature breakdown:',
    regionFaceShape: 'Face shape',
    regionEyebrows: 'Eyebrows',
    regionNose: 'Nose',
    regionEyes: 'Eyes',
    regionMouth: 'Mouth',
    regionSimilar: 'similar',
    regionClose: 'somewhat similar',
    regionDifferent: 'different',
  },
  vi: {
    title: 'Kiểm tra độ giống khuôn mặt',
    subtitle: 'Đưa hai khuôn mặt trở lên vào webcam — độ giống từng cặp hiển thị bên dưới.',
    startCamera: 'Bật camera',
    freeze: 'Tạm dừng',
    resume: 'Tiếp tục',
    stopCamera: 'Tắt camera',
    langButton: 'English',
    faceLabel: (n) => `Mặt ${n}`,
    statusLoading: 'Đang tải mô hình…',
    statusModelsLoaded: 'Đã tải mô hình. Bấm "Bật camera".',
    statusModelsFailed: (msg) => `Tải mô hình thất bại: ${msg}`,
    statusDetecting: 'Đang nhận diện khuôn mặt…',
    statusFrozen: 'Đã dừng hình — kết quả được giữ nguyên.',
    statusStopped: 'Camera đã tắt. Bấm "Bật camera" để chạy lại.',
    statusCameraError: (msg) => `Lỗi camera: ${msg}`,
    statusNoFaces: 'Không phát hiện khuôn mặt nào.',
    statusOneFace: 'Phát hiện 1 khuôn mặt — cần ít nhất 2 để so sánh.',
    statusFaceCount: (n) => `Phát hiện ${n} khuôn mặt.`,
    verdictSame: 'Có thể cùng một người',
    verdictVerySimilar: 'Rất giống',
    verdictSomewhat: 'Khá giống',
    verdictDifferent: 'Khác nhau',
    detailsTitle: 'So sánh đặc điểm:',
    regionFaceShape: 'Hình dáng mặt',
    regionEyebrows: 'Lông mày',
    regionNose: 'Mũi',
    regionEyes: 'Mắt',
    regionMouth: 'Miệng',
    regionSimilar: 'giống',
    regionClose: 'hơi giống',
    regionDifferent: 'khác',
  },
};

let running = false;
let frozen = false;
let modelsReady = false;
let lang = loadLang();
let lastStatus = { key: 'statusLoading', args: [] };
let lastDetections = null;

function loadLang() {
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (stored === 'en' || stored === 'vi') return stored;
  } catch (_) {
    // localStorage unavailable (privacy mode) — fall through to default.
  }
  return 'en';
}

function t(key, ...args) {
  const entry = I18N[lang][key];
  return typeof entry === 'function' ? entry(...args) : entry;
}

function setStatus(key, ...args) {
  lastStatus = { key, args };
  statusEl.textContent = t(key, ...args);
}

function applyLanguage() {
  document.documentElement.lang = lang;
  titleEl.textContent = t('title');
  subtitleEl.textContent = t('subtitle');
  startBtn.textContent = t('startCamera');
  freezeBtn.textContent = frozen ? t('resume') : t('freeze');
  stopBtn.textContent = t('stopCamera');
  langBtn.textContent = t('langButton');
  const status = lastStatus;
  if (running && lastDetections) {
    drawDetections(lastDetections);
    renderPairs(lastDetections);
  }
  setStatus(status.key, ...status.args);
}

function setLanguage(next) {
  lang = next;
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch (_) {
    // Persistence best-effort only.
  }
  applyLanguage();
}

const MODELS = [
  { net: faceapi.nets.tinyFaceDetector, label: 'TinyFaceDetector (face detection)' },
  { net: faceapi.nets.faceLandmark68Net, label: 'FaceLandmark68Net (68-point landmarks)' },
  { net: faceapi.nets.faceRecognitionNet, label: 'FaceRecognitionNet (128-d descriptors)' },
];

async function loadModels() {
  await Promise.all(MODELS.map(({ net }) => net.loadFromUri('models')));
  modelsReady = true;
  setStatus('statusModelsLoaded');
  modelsEl.innerHTML = MODELS.map(
    ({ label }) => `<span class="chip">${label}</span>`
  ).join('');
  modelsEl.style.display = 'flex';
}

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
    audio: false,
  });
  video.srcObject = stream;
  await new Promise((res) => (video.onloadedmetadata = res));
  overlay.width = video.videoWidth;
  overlay.height = video.videoHeight;
  running = true;
  startBtn.disabled = true;
  freezeBtn.disabled = false;
  stopBtn.disabled = false;
  setStatus('statusDetecting');
  detectLoop();
}

function stopCamera() {
  running = false;
  const stream = video.srcObject;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  frozen = false;
  lastDetections = null;
  video.pause();
  overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
  resultsEl.innerHTML = '';
  startBtn.disabled = false;
  freezeBtn.disabled = true;
  freezeBtn.textContent = t('freeze');
  stopBtn.disabled = true;
  setStatus('statusStopped');
}

function similarityPercent(distance) {
  const pct = Math.max(0, Math.min(1, 1 - distance / MAX_DIST)) * 100;
  return pct;
}

function verdictFor(distance) {
  if (distance < 0.4) return { text: t('verdictSame'), color: 'var(--good)' };
  if (distance < SAME_PERSON_DIST) return { text: t('verdictVerySimilar'), color: 'var(--mid)' };
  if (distance < 0.75) return { text: t('verdictSomewhat'), color: 'var(--mid)' };
  return { text: t('verdictDifferent'), color: 'var(--bad)' };
}

function barColor(pct) {
  if (pct >= 60) return 'var(--good)';
  if (pct >= 40) return 'var(--mid)';
  return 'var(--bad)';
}

// Normalize 68 landmark points for pose-independent comparison: translate the
// centroid to the origin, rotate so the eye line is horizontal, scale so the
// mean distance from the centroid is 1.
function normalizeLandmarks(positions) {
  const n = positions.length;
  let cx = 0, cy = 0;
  for (const p of positions) { cx += p.x; cy += p.y; }
  cx /= n; cy /= n;

  const eyeCenter = (start, end) => {
    let x = 0, y = 0;
    for (let i = start; i < end; i++) { x += positions[i].x; y += positions[i].y; }
    const m = end - start;
    return { x: x / m, y: y / m };
  };
  const right = eyeCenter(36, 42);
  const left = eyeCenter(42, 48);
  const angle = Math.atan2(left.y - right.y, left.x - right.x);
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);

  const pts = positions.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  });
  let scale = 0;
  for (const p of pts) scale += Math.hypot(p.x, p.y);
  scale /= n;
  return pts.map((p) => ({ x: p.x / scale, y: p.y / scale }));
}

// Per-region mean point distance between two faces' normalized landmarks.
function compareRegions(landmarksA, landmarksB) {
  const a = normalizeLandmarks(landmarksA.positions);
  const b = normalizeLandmarks(landmarksB.positions);
  return LANDMARK_REGIONS.map(({ key, start, end }) => {
    let sum = 0;
    for (let i = start; i < end; i++) {
      sum += Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y);
    }
    return { key, dist: sum / (end - start) };
  });
}

function regionVerdict(dist) {
  if (dist < REGION_SAME_DIST) return { key: 'regionSimilar', color: 'var(--good)' };
  if (dist < REGION_DIFF_DIST) return { key: 'regionClose', color: 'var(--mid)' };
  return { key: 'regionDifferent', color: 'var(--bad)' };
}

// Frozen-only detail block: which facial features match and which differ.
function renderRegionDetails(detA, detB) {
  if (!frozen || !detA.landmarks || !detB.landmarks) return '';
  const items = compareRegions(detA.landmarks, detB.landmarks).map(({ key, dist }) => {
    const v = regionVerdict(dist);
    return `<span class="region" style="color:${v.color}">${t(key)}: ${t(v.key)}</span>`;
  });
  return `
    <div class="details">
      <span class="details-title">${t('detailsTitle')}</span>
      ${items.join('')}
    </div>
  `;
}

function drawDetections(detections) {
  const ctx = overlay.getContext('2d');
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  detections.forEach((det, i) => {
    const { x, y, width, height } = det.detection.box;
    const color = COLORS[i % COLORS.length];
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, width, height);
    ctx.fillStyle = color;
    ctx.fillRect(x, y - 28, 88, 28);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 16px sans-serif';
    // Canvas is mirrored via CSS; flip text back so it reads correctly.
    ctx.save();
    ctx.translate(x + 44, y - 8);
    ctx.scale(-1, 1);
    ctx.textAlign = 'center';
    ctx.fillText(t('faceLabel', i + 1), 0, 0);
    ctx.restore();
  });
}

function renderPairs(detections) {
  if (detections.length < 2) {
    resultsEl.innerHTML = '';
    setStatus(detections.length === 1 ? 'statusOneFace' : 'statusNoFaces');
    return;
  }
  setStatus('statusFaceCount', detections.length);

  const rows = [];
  for (let i = 0; i < detections.length; i++) {
    for (let j = i + 1; j < detections.length; j++) {
      const dist = faceapi.euclideanDistance(
        detections[i].descriptor,
        detections[j].descriptor
      );
      const pct = similarityPercent(dist);
      const verdict = verdictFor(dist);
      rows.push(`
        <div class="pair">
          <div class="names">
            <span style="color:${COLORS[i % COLORS.length]}">${t('faceLabel', i + 1)}</span>
            ↔
            <span style="color:${COLORS[j % COLORS.length]}">${t('faceLabel', j + 1)}</span>
          </div>
          <div class="bar-wrap">
            <div class="bar" style="width:${pct.toFixed(1)}%;background:${barColor(pct)}"></div>
          </div>
          <div class="pct">${pct.toFixed(1)}%</div>
          <div class="verdict" style="color:${verdict.color}">${verdict.text}</div>
          ${renderRegionDetails(detections[i], detections[j])}
        </div>
      `);
    }
  }
  resultsEl.innerHTML = rows.join('');
}

async function detectLoop() {
  if (!running) return;
  if (!frozen) {
    const detections = await faceapi
      .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 }))
      .withFaceLandmarks()
      .withFaceDescriptors();
    lastDetections = detections;
    drawDetections(detections);
    renderPairs(detections);
  }
  requestAnimationFrame(detectLoop);
}

startBtn.addEventListener('click', async () => {
  if (!modelsReady) return;
  try {
    await startCamera();
  } catch (err) {
    setStatus('statusCameraError', err.message);
  }
});

freezeBtn.addEventListener('click', () => {
  frozen = !frozen;
  if (frozen) {
    video.pause();
  } else {
    video.play();
  }
  freezeBtn.textContent = frozen ? t('resume') : t('freeze');
  // Re-render so the region detail block appears/disappears immediately.
  if (running && lastDetections) renderPairs(lastDetections);
  setStatus(frozen ? 'statusFrozen' : 'statusDetecting');
});

stopBtn.addEventListener('click', stopCamera);

langBtn.addEventListener('click', () => {
  setLanguage(lang === 'en' ? 'vi' : 'en');
});

applyLanguage();

loadModels().catch((err) => {
  setStatus('statusModelsFailed', err.message);
});
