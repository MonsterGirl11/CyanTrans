'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('text tool input is borderless with a Cyan AI mark and soft focus glow', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /class="tool-textarea-wrap"/u);
  assert.match(html, /class="tool-ai-mark"/u);
  assert.match(css, /rgba\(10, 15, 25, 0\.5\)/u);
  assert.match(css, /inset 0 0 18px rgba\(34, 211, 238, 0\.08\)/u);
  assert.match(css, /outline: none !important/u);
});

test('bottom actions are rebalanced and the explain tool moves to the header', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const css = read('src/renderer/overlay/overlay.css');
  const js = read('src/renderer/overlay/overlay.js');
  assert.match(html, /tool-header-actions/u);
  assert.match(html, /让 Cyan 解释这段文本/u);
  assert.match(html, /tool-clear-ghost/u);
  assert.match(html, /Ctrl\+Enter 翻译/u);
  assert.match(css, /linear-gradient\(135deg, #22d3ee 0%, #10b981 100%\)/u);
  assert.match(css, /tool-clear-ghost/u);
  assert.match(js, /event\.ctrlKey \|\| event\.metaKey/u);
});

test('panel floats with glow, padding and a scale+fade entrance', () => {
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(css, /0 10px 40px rgba\(6, 182, 212, 0\.15\)/u);
  assert.match(css, /tool-content-pop-in/u);
  assert.match(css, /tool-panel-fade-in/u);
  assert.match(css, /prefers-reduced-motion/u);
});
