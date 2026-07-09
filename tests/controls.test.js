'use strict';
// Lifecycle tests: model loading, start/freeze/stop buttons, detect loop state.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, makeDetection, descriptorPair, circleLandmarks } = require('./helpers/harness');

async function startedHarness(opts) {
  const h = createHarness(opts);
  await h.flush(); // let loadModels() resolve
  const [a, b] = descriptorPair(0.5);
  h.setDetections([makeDetection(a), makeDetection(b)]);
  await h.els.startBtn.click();
  await h.flush(); // let first detectLoop pass finish
  return h;
}

describe('model loading', () => {
  test('success → status prompt, model chips shown', async () => {
    const h = createHarness();
    await h.flush();
    assert.equal(h.els.status.textContent, 'Models loaded. Click "Start camera".');
    assert.equal((h.els.models.innerHTML.match(/class="chip"/g) || []).length, 3);
    assert.equal(h.els.models.style.display, 'flex');
  });

  test('failure → error status, start button does nothing', async () => {
    const h = createHarness({ failModels: true });
    await h.flush();
    assert.equal(h.els.status.textContent, 'Failed to load models: model fetch failed');
    await h.els.startBtn.click();
    await h.flush();
    assert.equal(h.calls.getUserMedia, 0); // modelsReady guard held
  });
});

describe('start camera', () => {
  test('enables freeze/stop, disables start, sizes overlay, runs detection', async () => {
    const h = await startedHarness();
    assert.equal(h.els.startBtn.disabled, true);
    assert.equal(h.els.freezeBtn.disabled, false);
    assert.equal(h.els.stopBtn.disabled, false);
    assert.equal(h.overlay.width, 640);
    assert.equal(h.overlay.height, 480);
    assert.equal(h.calls.detectAllFaces, 1);
    assert.match(h.els.results.innerHTML, /class="pair"/);
    assert.ok(h.rafQueue.length > 0, 'next frame scheduled');
  });

  test('getUserMedia rejection → camera error in status', async () => {
    const h = createHarness({ cameraError: 'Permission denied' });
    await h.flush();
    await h.els.startBtn.click();
    assert.equal(h.els.status.textContent, 'Camera error: Permission denied');
  });
});

describe('freeze', () => {
  test('pauses video, locks results, skips detection while frozen', async () => {
    const h = await startedHarness();
    await h.els.freezeBtn.click();
    assert.equal(h.calls.pause, 1);
    assert.equal(h.els.freezeBtn.textContent, 'Resume');
    assert.equal(h.els.status.textContent, 'Frozen — results locked.');

    const before = h.calls.detectAllFaces;
    await h.stepFrame();
    await h.flush();
    assert.equal(h.calls.detectAllFaces, before, 'no detection while frozen');
    assert.ok(h.rafQueue.length > 0, 'loop stays alive while frozen');
  });

  test('toggling freeze shows region details, resume hides them', async () => {
    const h = createHarness();
    await h.flush();
    const [a, b] = descriptorPair(0.5);
    const lm = circleLandmarks();
    h.setDetections([makeDetection(a, undefined, lm), makeDetection(b, undefined, lm)]);
    await h.els.startBtn.click();
    await h.flush();
    assert.doesNotMatch(h.els.results.innerHTML, /class="details"/);

    await h.els.freezeBtn.click(); // freeze → details rendered from lastDetections
    assert.match(h.els.results.innerHTML, /class="details"/);
    assert.equal(h.els.status.textContent, 'Frozen — results locked.');

    await h.els.freezeBtn.click(); // resume → details gone
    assert.doesNotMatch(h.els.results.innerHTML, /class="details"/);
  });

  test('resume unpauses and detection continues', async () => {
    const h = await startedHarness();
    await h.els.freezeBtn.click();
    await h.els.freezeBtn.click(); // resume
    assert.equal(h.calls.play, 1);
    assert.equal(h.els.freezeBtn.textContent, 'Freeze');
    assert.equal(h.els.status.textContent, 'Detecting faces…');

    const before = h.calls.detectAllFaces;
    await h.stepFrame();
    await h.flush();
    assert.equal(h.calls.detectAllFaces, before + 1);
  });
});

describe('stop camera', () => {
  test('stops tracks, resets UI, halts loop', async () => {
    const h = await startedHarness();
    await h.els.stopBtn.click();

    assert.equal(h.stoppedTracks.length, 1);
    assert.equal(h.video.srcObject, null);
    assert.equal(h.els.results.innerHTML, '');
    assert.equal(h.els.startBtn.disabled, false);
    assert.equal(h.els.freezeBtn.disabled, true);
    assert.equal(h.els.freezeBtn.textContent, 'Freeze');
    assert.equal(h.els.stopBtn.disabled, true);
    assert.equal(h.els.status.textContent, 'Camera stopped. Click "Start camera" to resume.');
    assert.ok(
      h.ctx2d.calls.some((c) => c.method === 'clearRect'),
      'overlay cleared'
    );

    // Queued frame fires once more but `running` is false: no detection, no reschedule.
    const before = h.calls.detectAllFaces;
    while (await h.stepFrame()) await h.flush();
    assert.equal(h.calls.detectAllFaces, before);
    assert.equal(h.rafQueue.length, 0, 'loop halted');
  });

  test('stop after freeze resets frozen state', async () => {
    const h = await startedHarness();
    await h.els.freezeBtn.click();
    await h.els.stopBtn.click();
    assert.equal(h.els.freezeBtn.textContent, 'Freeze');
    // Restart: detection runs again (frozen flag was reset).
    await h.els.startBtn.click();
    await h.flush();
    assert.ok(h.calls.detectAllFaces >= 2);
  });
});
