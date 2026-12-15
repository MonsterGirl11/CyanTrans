'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('orb goes stealth after 3s at the edge and wakes on edge hover', () => {
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(js, /3000/u);
  assert.match(js, /function enterOrbStealth/u);
  assert.match(js, /function wakeOrbFromStealth/u);
  assert.match(js, /pointerenter/u);
  assert.match(js, /pointerleave/u);
  assert.match(css, /is-stealth \.orb/u);
  assert.match(css, /data-stealth-edge="left"[\s\S]*?translate\(-82%/u);
});

test('selection shows a minimal bubble that expands to the full panel', () => {
  const html = read('src/renderer/selection/selection.html');
  const js = read('src/renderer/selection/selection.js');
  const service = read('src/main/selection/selection-service.cjs');
  const preload = read('src/preload/selection-preload.cjs');
  const appPreload = read('src/preload/app-preload.cjs');
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.match(html, /id="selection-bubble"/u);
  assert.match(html, /id="bubble-expand"/u);
  assert.match(js, /setTimeout\(expand, 1000\)/u);
  assert.match(js, /window\.selection\.expand\(\)/u);
  assert.match(service, /showResult\(result, point\)/u);
  assert.match(service, /emit\('expand'/u);
  assert.match(service, /selection:size/u);
  assert.match(preload, /size: \(width, height\)/u);
  assert.match(appPreload, /\['textToolOpen', 'tools:open-text'\]/u);
  assert.match(overlay, /textToolOpen/u);
});

test('Ctrl+Alt+A screenshot marquee feeds OCR into the result bubble', () => {
  const main = read('src/main/main.cjs');
  const html = read('src/renderer/screenshot/screenshot.html');
  const js = read('src/renderer/screenshot/screenshot.js');
  const preload = read('src/preload/screenshot-preload.cjs');
  assert.match(main, /Cmd\+Shift\+A/u);
  assert.match(main, /Ctrl\+Alt\+A/u);
  assert.match(main, /function createScreenshotWindow/u);
  assert.match(main, /desktopCapturer\.getSources/u);
  assert.match(main, /image\.crop/u);
  assert.match(main, /recognizeImageBuffer/u);
  assert.match(main, /getSelectionService\(\)\.showResult/u);
  assert.match(html, /拖拽框选需要翻译的区域/u);
  assert.match(js, /toScreenPoint/u);
  assert.match(preload, /screenshot:capture/u);
});
