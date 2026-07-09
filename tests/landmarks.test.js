'use strict';
// Landmark region comparison: normalizeLandmarks pose invariance,
// compareRegions per-region distances, regionVerdict thresholds.

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, circleLandmarks, perturbMouth } = require('./helpers/harness');

const REGION_KEYS = ['regionFaceShape', 'regionEyebrows', 'regionNose', 'regionEyes', 'regionMouth'];

describe('normalizeLandmarks', () => {
  let h;
  beforeEach(() => { h = createHarness(); });

  test('translation and scale invariance', () => {
    const a = h.app.normalizeLandmarks(circleLandmarks().positions);
    const b = h.app.normalizeLandmarks(
      circleLandmarks({ cx: 400, cy: 300, r: 120 }).positions
    );
    for (let i = 0; i < 68; i++) {
      assert.ok(Math.abs(a[i].x - b[i].x) < 1e-9, `x[${i}]`);
      assert.ok(Math.abs(a[i].y - b[i].y) < 1e-9, `y[${i}]`);
    }
  });

  test('rotation invariance (eye line re-leveled)', () => {
    const a = h.app.normalizeLandmarks(circleLandmarks().positions);
    const b = h.app.normalizeLandmarks(circleLandmarks({ rotate: 0.5 }).positions);
    for (let i = 0; i < 68; i++) {
      assert.ok(Math.abs(a[i].x - b[i].x) < 1e-9, `x[${i}]`);
      assert.ok(Math.abs(a[i].y - b[i].y) < 1e-9, `y[${i}]`);
    }
  });

  test('output has centroid at origin and mean radius 1', () => {
    const pts = h.app.normalizeLandmarks(circleLandmarks().positions);
    let cx = 0, cy = 0, r = 0;
    for (const p of pts) { cx += p.x; cy += p.y; r += Math.hypot(p.x, p.y); }
    assert.ok(Math.abs(cx / 68) < 1e-9);
    assert.ok(Math.abs(cy / 68) < 1e-9);
    assert.ok(Math.abs(r / 68 - 1) < 1e-9);
  });
});

describe('compareRegions', () => {
  let h;
  beforeEach(() => { h = createHarness(); });

  test('identical faces → all five regions at distance 0', () => {
    const lm = circleLandmarks();
    const regions = h.app.compareRegions(lm, lm);
    assert.deepEqual(Array.from(regions, (r) => r.key), REGION_KEYS);
    for (const r of regions) assert.ok(r.dist < 1e-9, r.key);
  });

  test('same face at different pose/size → all regions read similar', () => {
    const regions = h.app.compareRegions(
      circleLandmarks(),
      circleLandmarks({ cx: 350, cy: 250, r: 90, rotate: 0.3 })
    );
    for (const r of regions) assert.ok(r.dist < 0.08, `${r.key}: ${r.dist}`);
  });

  test('perturbed mouth → mouth different, other regions similar', () => {
    const base = circleLandmarks();
    const regions = h.app.compareRegions(base, perturbMouth(base, 15));
    const byKey = Object.fromEntries(regions.map((r) => [r.key, r.dist]));
    assert.ok(byKey.regionMouth > 0.15, `mouth: ${byKey.regionMouth}`);
    for (const key of REGION_KEYS.filter((k) => k !== 'regionMouth')) {
      assert.ok(byKey[key] < 0.08, `${key}: ${byKey[key]}`);
    }
  });
});

describe('regionVerdict', () => {
  let h;
  beforeEach(() => { h = createHarness(); });

  test('boundaries: <0.08 similar, <0.15 somewhat, else different', () => {
    assert.equal(h.app.regionVerdict(0).key, 'regionSimilar');
    assert.equal(h.app.regionVerdict(0.079).key, 'regionSimilar');
    assert.equal(h.app.regionVerdict(0.08).key, 'regionClose');
    assert.equal(h.app.regionVerdict(0.149).key, 'regionClose');
    assert.equal(h.app.regionVerdict(0.15).key, 'regionDifferent');
    assert.equal(h.app.regionVerdict(1).key, 'regionDifferent');
  });

  test('verdict colors map good/mid/bad', () => {
    assert.equal(h.app.regionVerdict(0).color, 'var(--good)');
    assert.equal(h.app.regionVerdict(0.1).color, 'var(--mid)');
    assert.equal(h.app.regionVerdict(0.2).color, 'var(--bad)');
  });
});
