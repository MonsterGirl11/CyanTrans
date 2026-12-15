'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('image panel splits into a 50/50 layout with a contained preview', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /class="tool-image-layout"/u);
  assert.match(html, /class="tool-image-left"/u);
  assert.match(html, /class="tool-image-right"/u);
  assert.match(css, /tool-image-layout[\s\S]*?grid-template-columns: 1fr 1fr/u);
  assert.match(css, /tool-image-preview img[\s\S]*?object-fit: contain/u);
  assert.match(css, /rgba\(10, 15, 25, 0\.6\)/u);
});

test('results are layered into OCR / translation / Cyan summary blocks', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /id="img-copy-all"/u);
  assert.match(html, /id="img-export-word"/u);
  assert.match(html, /id="img-rerun"/u);
  assert.match(html, /id="tool-image-meta"/u);
  assert.match(html, /Cyan 摘要/u);
  assert.match(css, /img-block-summary/u);
  assert.match(css, /1px dashed/u);
  assert.match(css, /linear-gradient\(135deg, rgba\(52, 211, 153/u);
});

test('results column gets a slim teal custom scrollbar', () => {
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(css, /tool-image-results::-webkit-scrollbar\s*\{[\s\S]*?width: 6px/u);
  assert.match(css, /scrollbar-thumb[\s\S]*?linear-gradient\(180deg, #22d3ee, #34d399\)/u);
});

test('aligned bilingual pairs, typing animation and fold/expand', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /id="img-aligned"/u);
  assert.match(html, /id="img-expand"/u);
  assert.match(js, /imagePairsFor/u);
  assert.match(js, /typeImageLine/u);
  assert.match(js, /animateImagePairs/u);
  assert.match(js, /is-folded/u);
  assert.match(css, /img-pair-translation/u);
});

test('floating tools, scanner laser and OCR denoise prompt exist', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  const agent = read('src/main/agent/agent-service.cjs');
  const main = read('src/main/main.cjs');
  assert.match(html, /img-floating-tools/u);
  assert.match(js, /imgCopyAll/u);
  assert.match(js, /reRecognizeImage/u);
  assert.match(css, /is-scanning::after/u);
  assert.match(css, /@keyframes image-scan/u);
  assert.match(agent, /过滤掉图片中的 UI 按钮文字、页码、水印/u);
  assert.match(agent, /还原原文的段落排版结构/u);
  assert.match(main, /tools:re-recognize/u);
  assert.match(main, /tools:export-ocr-word/u);
});

test('toolbar uses pill buttons with icons and a shortcut badge', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const css = read('src/renderer/overlay/overlay.css');
  const js = read('src/renderer/overlay/overlay.js');
  assert.match(html, /tool-image-pill/u);
  assert.match(html, /tool-shortcut-badge/u);
  assert.match(css, /border-radius: 999px/u);
  assert.match(js, /imgCopyAll/u);
  assert.match(js, /已复制全部译文/u);
});
