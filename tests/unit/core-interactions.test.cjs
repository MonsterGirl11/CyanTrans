'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('double-click copies bilingual subtitle and tool text', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /id="panel-explain"/u);
  assert.match(html, /id="tool-explain"/u);
  assert.match(js, /copyBilingual/u);
  assert.match(js, /已复制双语对照/u);
  assert.match(js, /row\.dataset\.source/u);
  assert.match(js, /addEventListener\('dblclick'/u);
  assert.match(css, /\.panel-translation,[\s\S]*?user-select:\s*none/u);
});

test('Alt+T globally toggles and focuses the text tool', () => {
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.match(main, /['"]Alt\+T['"]/u);
  assert.match(main, /tools:toggle-text/u);
  assert.match(preload, /\['textToolShortcut', 'tools:toggle-text'\]/u);
  assert.match(overlay, /textToolShortcut/u);
  assert.match(overlay, /toolTextInput\?\.focus/u);
});

test('Cyan explain uses the requested prompt and 50 character limit', () => {
  const agent = read('src/main/agent/agent-service.cjs');
  const tools = read('src/main/tools-service.cjs');
  const main = read('src/main/main.cjs');
  assert.match(agent, /请结合语境，用不超过50字解释这段文本的深层含义、梗或语法点/u);
  assert.match(agent, /slice\(0, 50\)/u);
  assert.match(tools, /async explainText/u);
  assert.match(main, /tools:explain-text/u);
  assert.match(main, /tools:explain-text/u);
});

test('explanation UI sits below the result with a Cyan star tooltip', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /id="tool-text-explanation"/u);
  assert.match(html, /id="panel-explanation"/u);
  assert.match(html, /让 Cyan 解释一下/u);
  assert.match(css, /\.tool-explanation/u);
  assert.match(css, /\.panel-explanation/u);
});
