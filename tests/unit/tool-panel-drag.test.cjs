'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('text tool header is wired to pointer drag and excludes controls', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const js = read('src/renderer/overlay/overlay.js');
  assert.match(html, /<header class="tool-header" id="tool-header">/u);
  assert.match(html, /id="tool-close"/u);
  assert.match(html, /id="tool-translate"/u);
  assert.match(html, /id="tool-clear"/u);
  assert.match(html, /id="tool-text-input"/u);
  assert.match(js, /el\.toolHeader\?\.addEventListener\('pointerdown'/u);
  assert.match(js, /closest\('button, textarea, input, select, a'\)/u);
  assert.match(js, /toolPanelDrag\.active/u);
});

test('panel drag changes CSS offsets only, never window bounds', () => {
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(js, /setProperty\('--tool-dx'/u);
  assert.match(js, /setProperty\('--tool-dy'/u);
  assert.match(js, /startLeft|offsetX/u);
  assert.doesNotMatch(js, /toolPanel.*style\.width|toolPanel.*style\.height/u);
  assert.doesNotMatch(js, /setBounds\(/u);
  assert.match(css, /\.tool-panel[\s\S]*?--tool-dx/u);
  assert.match(css, /\.tool-header[\s\S]*?cursor:\s*grab/u);
  assert.match(css, /\.tool-panel[\s\S]*?-webkit-app-region:\s*no-drag/u);
});

test('overlay remains always-on-top and non-resizable', () => {
  const main = read('src/main/main.cjs');
  const start = main.indexOf('function createOverlayWindow()');
  const end = main.indexOf('function ', start + 10);
  const overlay = main.slice(start, end);
  assert.match(overlay, /alwaysOnTop:\s*true/u);
  assert.match(overlay, /resizable:\s*false/u);
});
