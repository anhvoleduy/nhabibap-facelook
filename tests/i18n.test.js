'use strict';
// i18n tests: language default, localStorage persistence, toggle button,
// translated statuses/verdicts/labels, re-render on switch.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, makeDetection, descriptorPair, circleLandmarks, perturbMouth } = require('./helpers/harness');

describe('language default and persistence', () => {
  test('no stored language → English UI', async () => {
    const h = createHarness();
    assert.equal(h.els.title.textContent, 'Face Similarity Check');
    assert.equal(h.els.startBtn.textContent, 'Start camera');
    assert.equal(h.els.langBtn.textContent, 'Tiếng Việt');
    await h.flush();
    assert.equal(h.els.status.textContent, 'Models loaded. Click "Start camera".');
  });

  test('stored "vi" → Vietnamese UI on load', async () => {
    const h = createHarness({ storedLang: 'vi' });
    assert.equal(h.els.title.textContent, 'Kiểm tra độ giống khuôn mặt');
    assert.equal(h.els.startBtn.textContent, 'Bật camera');
    assert.equal(h.els.langBtn.textContent, 'English');
    assert.equal(h.app.document.documentElement.lang, 'vi');
    await h.flush();
    assert.equal(h.els.status.textContent, 'Đã tải mô hình. Bấm "Bật camera".');
  });

  test('invalid stored value falls back to English', () => {
    const h = createHarness({ storedLang: 'fr' });
    assert.equal(h.els.title.textContent, 'Face Similarity Check');
  });

  test('toggle click switches language and persists choice', async () => {
    const h = createHarness();
    await h.flush();
    await h.els.langBtn.click();
    assert.equal(h.storage.faceCheckLang, 'vi');
    assert.equal(h.els.title.textContent, 'Kiểm tra độ giống khuôn mặt');
    assert.equal(h.els.stopBtn.textContent, 'Tắt camera');
    assert.equal(h.els.langBtn.textContent, 'English');
    await h.els.langBtn.click(); // back to English
    assert.equal(h.storage.faceCheckLang, 'en');
    assert.equal(h.els.title.textContent, 'Face Similarity Check');
  });
});

describe('translated dynamic text', () => {
  async function startedVi() {
    const h = createHarness({ storedLang: 'vi' });
    await h.flush();
    const [a, b] = descriptorPair(0.5);
    h.setDetections([makeDetection(a), makeDetection(b)]);
    await h.els.startBtn.click();
    await h.flush();
    return h;
  }

  test('statuses, face labels and verdicts render in Vietnamese', async () => {
    const h = await startedVi();
    assert.equal(h.els.status.textContent, 'Phát hiện 2 khuôn mặt.');
    assert.match(h.els.results.innerHTML, /Mặt 1/);
    assert.match(h.els.results.innerHTML, /Mặt 2/);
    assert.match(h.els.results.innerHTML, /Rất giống/);
    const texts = h.ctx2d.calls.filter((c) => c.method === 'fillText');
    assert.equal(texts[0].args[0], 'Mặt 1');
  });

  test('verdictFor uses active language', () => {
    const h = createHarness({ storedLang: 'vi' });
    assert.equal(h.app.verdictFor(0.1).text, 'Có thể cùng một người');
    assert.equal(h.app.verdictFor(0.5).text, 'Rất giống');
    assert.equal(h.app.verdictFor(0.7).text, 'Khá giống');
    assert.equal(h.app.verdictFor(0.9).text, 'Khác nhau');
  });

  test('renderPairs status prompts translate (0 and 1 face)', () => {
    const h = createHarness({ storedLang: 'vi' });
    h.app.renderPairs([]);
    assert.equal(h.els.status.textContent, 'Không phát hiện khuôn mặt nào.');
    const [a] = descriptorPair(0);
    h.app.renderPairs([makeDetection(a)]);
    assert.equal(h.els.status.textContent, 'Phát hiện 1 khuôn mặt — cần ít nhất 2 để so sánh.');
  });

  test('freeze/resume labels and statuses translate', async () => {
    const h = await startedVi();
    await h.els.freezeBtn.click();
    assert.equal(h.els.freezeBtn.textContent, 'Tiếp tục');
    assert.equal(h.els.status.textContent, 'Đã dừng hình — kết quả được giữ nguyên.');
    await h.els.freezeBtn.click();
    assert.equal(h.els.freezeBtn.textContent, 'Tạm dừng');
    assert.equal(h.els.status.textContent, 'Đang nhận diện khuôn mặt…');
  });

  test('frozen region details render in Vietnamese', async () => {
    const h = createHarness({ storedLang: 'vi' });
    await h.flush();
    const [a] = descriptorPair(0);
    const base = circleLandmarks();
    h.setDetections([
      makeDetection(a, undefined, base),
      makeDetection(a, undefined, perturbMouth(base, 15)),
    ]);
    await h.els.startBtn.click();
    await h.flush();
    await h.els.freezeBtn.click();
    const html = h.els.results.innerHTML;
    assert.match(html, /So sánh đặc điểm:/);
    assert.match(html, /Miệng: khác/);
    assert.match(html, /Mắt: giống/);
    assert.match(html, /Hình dáng mặt: giống/);
  });

  test('stop camera status translates', async () => {
    const h = await startedVi();
    await h.els.stopBtn.click();
    assert.equal(h.els.status.textContent, 'Camera đã tắt. Bấm "Bật camera" để chạy lại.');
    assert.equal(h.els.freezeBtn.textContent, 'Tạm dừng');
  });

  test('camera error message translates', async () => {
    const h = createHarness({ storedLang: 'vi', cameraError: 'Permission denied' });
    await h.flush();
    await h.els.startBtn.click();
    assert.equal(h.els.status.textContent, 'Lỗi camera: Permission denied');
  });

  test('model load failure message translates', async () => {
    const h = createHarness({ storedLang: 'vi', failModels: true });
    await h.flush();
    assert.equal(h.els.status.textContent, 'Tải mô hình thất bại: model fetch failed');
  });
});

describe('language switch while running', () => {
  test('re-renders results and keeps frozen status after switch', async () => {
    const h = createHarness();
    await h.flush();
    const [a, b] = descriptorPair(0.5);
    h.setDetections([makeDetection(a), makeDetection(b)]);
    await h.els.startBtn.click();
    await h.flush();
    await h.els.freezeBtn.click(); // frozen — results locked

    await h.els.langBtn.click(); // switch to vi
    assert.match(h.els.results.innerHTML, /Mặt 1/);
    assert.match(h.els.results.innerHTML, /Rất giống/);
    assert.equal(h.els.status.textContent, 'Đã dừng hình — kết quả được giữ nguyên.');
    assert.equal(h.els.freezeBtn.textContent, 'Tiếp tục');
    const texts = h.ctx2d.calls.filter((c) => c.method === 'fillText');
    // Canvas labels redrawn in Vietnamese (two faces → last two labels).
    assert.deepEqual(texts.slice(-2).map((c) => c.args[0]), ['Mặt 1', 'Mặt 2']);
  });

  test('switch after stop leaves results empty', async () => {
    const h = createHarness();
    await h.flush();
    const [a, b] = descriptorPair(0.5);
    h.setDetections([makeDetection(a), makeDetection(b)]);
    await h.els.startBtn.click();
    await h.flush();
    await h.els.stopBtn.click();
    await h.els.langBtn.click();
    assert.equal(h.els.results.innerHTML, '');
    assert.equal(h.els.status.textContent, 'Camera đã tắt. Bấm "Bật camera" để chạy lại.');
  });
});
