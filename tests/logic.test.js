'use strict';
// Pure-function tests: similarity mapping, verdict thresholds, bar colors.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness } = require('./helpers/harness');

const { app } = createHarness();

describe('similarityPercent', () => {
  test('distance 0 → 100%', () => {
    assert.equal(app.similarityPercent(0), 100);
  });

  test('distance MAX_DIST (1.0) → 0%', () => {
    assert.equal(app.similarityPercent(1.0), 0);
  });

  test('distance 0.5 → 50%', () => {
    assert.equal(app.similarityPercent(0.5), 50);
  });

  test('clamps distances above MAX_DIST to 0%', () => {
    assert.equal(app.similarityPercent(1.5), 0);
  });

  test('clamps negative distances to 100%', () => {
    assert.equal(app.similarityPercent(-0.2), 100);
  });
});

describe('verdictFor thresholds', () => {
  const cases = [
    [0, 'Likely same person'],
    [0.39, 'Likely same person'],
    [0.4, 'Very similar'], // boundary: < 0.4 is exclusive
    [0.59, 'Very similar'],
    [0.6, 'Somewhat similar'], // boundary: < SAME_PERSON_DIST (0.6) exclusive
    [0.74, 'Somewhat similar'],
    [0.75, 'Different'], // boundary: < 0.75 exclusive
    [1.2, 'Different'],
  ];
  for (const [dist, expected] of cases) {
    test(`distance ${dist} → "${expected}"`, () => {
      assert.equal(app.verdictFor(dist).text, expected);
    });
  }

  test('verdict colors map good/mid/bad', () => {
    assert.equal(app.verdictFor(0.1).color, 'var(--good)');
    assert.equal(app.verdictFor(0.5).color, 'var(--mid)');
    assert.equal(app.verdictFor(0.7).color, 'var(--mid)');
    assert.equal(app.verdictFor(0.9).color, 'var(--bad)');
  });
});

describe('barColor', () => {
  test('>= 60 → good', () => {
    assert.equal(app.barColor(60), 'var(--good)');
    assert.equal(app.barColor(100), 'var(--good)');
  });

  test('40–59.9 → mid', () => {
    assert.equal(app.barColor(40), 'var(--mid)');
    assert.equal(app.barColor(59.9), 'var(--mid)');
  });

  test('< 40 → bad', () => {
    assert.equal(app.barColor(39.9), 'var(--bad)');
    assert.equal(app.barColor(0), 'var(--bad)');
  });
});
