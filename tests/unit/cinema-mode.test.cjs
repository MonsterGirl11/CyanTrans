'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('cinema mode strips every UI element down to the caption bar', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /id="panel-cinema"/u);
  assert.match(html, /id="cinema-exit"/u);
  assert.match(js, /function enterCinemaMode/u);
  assert.match(js, /function exitCinemaMode/u);
  assert.match(js, /cinemaMode = false/u);
  assert.match(js, /setOverlayFocusable\?\.\(false\)/u);
  assert.match(css, /cinema-mode \.orb,[\s\S]*?display: none/u);
  assert.match(css, /rgba\(0, 0, 0, 0\.2\)/u);
  assert.match(css, /cinema-mode \.panel-translation/u);
});

test('cinema bar drags, snaps to the bottom edge and dims after 2s', () => {
  const js = read('src/renderer/overlay/overlay.js');
  assert.match(js, /cinemaDrag/u);
  assert.match(js, /window\.innerHeight - snapDistance/u);
  assert.match(js, /window\.innerHeight - rect\.height - 64/u);
  assert.match(js, /cinemaDimTimer = setTimeout/u);
  assert.match(js, /2000/u);
  assert.match(js, /cinemaWakeExit/u);
  assert.match(js, /event\.key === 'Escape' && cinemaMode/u);
});

test('cinema bar stays click-through except on the bar itself', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /sanitizeRegion\(regions\.cinema\)/u);
  assert.match(main, /sanitizeRegion\(regions\.cinemaExit\)/u);
  assert.match(main, /pointInRegion\(localX, localY, overlayInteractiveRegions\.cinema\)/u);
  assert.match(main, /forward: true/u);
});
