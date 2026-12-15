'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('screenshot close fully destroys the capture overlay', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /function restoreOverlayAfterScreenshot/u);
  assert.match(main, /function closeScreenshotWindow/u);
  assert.match(main, /screenshotWindow\.destroy\(\)/u);
  assert.match(main, /screenshotWindow = null;[\s\S]*?restoreOverlayAfterScreenshot\(\)/u);
});

test('overlay mouse state and focus are restored after capture', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /overlayWindow\.setIgnoreMouseEvents\(false\)/u);
  assert.match(main, /overlayIgnoresMouse = false/u);
  assert.match(main, /overlayDragState = null/u);
  assert.match(main, /overlayPanelInteracting = false/u);
  assert.match(main, /settingsWindow\.show\(\)[\s\S]*?settingsWindow\.focus\(\)/u);
  assert.match(main, /webContents\.send\('overlay:reset'\)/u);
});

test('renderer resets stale drag state when overlay:reset arrives', () => {
  const preload = read('src/preload/app-preload.cjs');
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.match(preload, /'overlayReset', 'overlay:reset'/u);
  assert.match(overlay, /on\('overlayReset'/u);
  assert.match(overlay, /panelInteraction = null/u);
  assert.match(overlay, /toolPanelDrag\.active = false/u);
  assert.match(overlay, /scheduleInteractiveRegions\(\)/u);
});

test('clipboard capture tolerates missing Electron clipboard APIs', () => {
  const selection = read('src/main/selection/selection-service.cjs');
  assert.match(selection, /const read = \(name\) =>/u);
  assert.match(selection, /typeof clipboard\[name\] === 'function'/u);
});
