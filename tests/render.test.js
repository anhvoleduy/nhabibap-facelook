'use strict';
// Rendering tests: renderPairs HTML + status text, drawDetections canvas calls.

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, makeDetection, descriptorPair, circleLandmarks, perturbMouth } = require('./helpers/harness');

const COLORS = ['#4f8ef7', '#e6b23a', '#34c77b', '#e05555', '#b06ef7', '#4fd0e0'];

function countPairs(html) {
  return (html.match(/class="pair"/g) || []).length;
}

describe('renderPairs', () => {
  let h;
  beforeEach(() => { h = createHarness(); });

  test('no faces → empty results, "No faces detected."', () => {
    h.els.results.innerHTML = 'stale';
    h.app.renderPairs([]);
    assert.equal(h.els.results.innerHTML, '');
    assert.equal(h.els.status.textContent, 'No faces detected.');
  });

  test('one face → empty results, prompt for second face', () => {
    const [a] = descriptorPair(0);
    h.app.renderPairs([makeDetection(a)]);
    assert.equal(h.els.results.innerHTML, '');
    assert.equal(h.els.status.textContent, '1 face detected — need at least 2 to compare.');
  });

  test('two identical faces → one pair at 100.0%, "Likely same person"', () => {
    const [a] = descriptorPair(0);
    h.app.renderPairs([makeDetection(a), makeDetection(a)]);
    assert.equal(h.els.status.textContent, '2 faces detected.');
    const html = h.els.results.innerHTML;
    assert.equal(countPairs(html), 1);
    assert.match(html, /100\.0%/);
    assert.match(html, /Likely same person/);
    assert.match(html, /width:100\.0%/);
  });

  test('distance 0.8 → 20.0%, "Different", bad bar color', () => {
    const [a, b] = descriptorPair(0.8);
    h.app.renderPairs([makeDetection(a), makeDetection(b)]);
    const html = h.els.results.innerHTML;
    assert.match(html, /20\.0%/);
    assert.match(html, /Different/);
    assert.match(html, /background:var\(--bad\)/);
  });

  test('three faces → three pairwise rows (1↔2, 1↔3, 2↔3)', () => {
    const [a, b] = descriptorPair(0.5);
    const c = new Array(128).fill(0);
    c[1] = 0.3;
    h.app.renderPairs([makeDetection(a), makeDetection(b), makeDetection(c)]);
    assert.equal(h.els.status.textContent, '3 faces detected.');
    assert.equal(countPairs(h.els.results.innerHTML), 3);
    assert.match(h.els.results.innerHTML, /Face 3/);
  });

  test('face labels use per-face colors', () => {
    const [a, b] = descriptorPair(0.5);
    h.app.renderPairs([makeDetection(a), makeDetection(b)]);
    const html = h.els.results.innerHTML;
    assert.match(html, new RegExp(`color:${COLORS[0]}`));
    assert.match(html, new RegExp(`color:${COLORS[1]}`));
  });
});

describe('renderPairs region details (frozen)', () => {
  let h;
  beforeEach(() => { h = createHarness(); });

  test('not frozen → no details block even with landmarks', () => {
    const [a] = descriptorPair(0);
    const lm = circleLandmarks();
    h.app.renderPairs([makeDetection(a, undefined, lm), makeDetection(a, undefined, lm)]);
    assert.doesNotMatch(h.els.results.innerHTML, /class="details"/);
  });

  test('frozen + identical landmarks → all five regions "similar"', async () => {
    await h.els.freezeBtn.click(); // sets frozen
    const [a] = descriptorPair(0);
    const lm = circleLandmarks();
    h.app.renderPairs([makeDetection(a, undefined, lm), makeDetection(a, undefined, lm)]);
    const html = h.els.results.innerHTML;
    assert.match(html, /Feature breakdown:/);
    for (const label of ['Face shape', 'Eyebrows', 'Nose', 'Eyes', 'Mouth']) {
      assert.match(html, new RegExp(`${label}: similar`));
    }
    assert.equal((html.match(/: similar/g) || []).length, 5);
  });

  test('frozen + perturbed mouth → mouth flagged different, eyes similar', async () => {
    await h.els.freezeBtn.click();
    const [a] = descriptorPair(0);
    const base = circleLandmarks();
    h.app.renderPairs([
      makeDetection(a, undefined, base),
      makeDetection(a, undefined, perturbMouth(base, 15)),
    ]);
    const html = h.els.results.innerHTML;
    assert.match(html, /color:var\(--bad\)">Mouth: different/);
    assert.match(html, /color:var\(--good\)">Eyes: similar/);
  });

  test('frozen without landmarks → no details block', async () => {
    await h.els.freezeBtn.click();
    const [a] = descriptorPair(0);
    h.app.renderPairs([makeDetection(a), makeDetection(a)]);
    assert.doesNotMatch(h.els.results.innerHTML, /class="details"/);
    assert.match(h.els.results.innerHTML, /class="pair"/); // main row still renders
  });
});

describe('drawDetections', () => {
  let h;
  beforeEach(() => { h = createHarness(); });

  test('clears canvas before drawing', () => {
    h.app.drawDetections([]);
    assert.equal(h.ctx2d.calls[0].method, 'clearRect');
  });

  test('draws box + label background per face at detection coords', () => {
    const [a] = descriptorPair(0);
    const box = { x: 30, y: 60, width: 120, height: 140 };
    h.app.drawDetections([makeDetection(a, box)]);
    const strokes = h.ctx2d.calls.filter((c) => c.method === 'strokeRect');
    assert.equal(strokes.length, 1);
    assert.deepEqual(strokes[0].args, [30, 60, 120, 140]);
    const fills = h.ctx2d.calls.filter((c) => c.method === 'fillRect');
    assert.deepEqual(fills[0].args, [30, 60 - 28, 88, 28]); // label bg above box
  });

  test('cycles through COLORS by face index (face 7 wraps to color 0)', () => {
    const [a] = descriptorPair(0);
    const dets = Array.from({ length: 7 }, () => makeDetection(a));
    h.app.drawDetections(dets);
    const strokeColors = h.ctx2d.calls
      .filter((c) => c.set === 'strokeStyle')
      .map((c) => c.value);
    assert.deepEqual(strokeColors.slice(0, 6), COLORS);
    assert.equal(strokeColors[6], COLORS[0]);
  });

  test('flips label text back against CSS mirror (scale(-1, 1))', () => {
    const [a] = descriptorPair(0);
    h.app.drawDetections([makeDetection(a)]);
    const scales = h.ctx2d.calls.filter((c) => c.method === 'scale');
    assert.equal(scales.length, 1);
    assert.deepEqual(scales[0].args, [-1, 1]);
    const texts = h.ctx2d.calls.filter((c) => c.method === 'fillText');
    assert.equal(texts[0].args[0], 'Face 1');
  });
});
