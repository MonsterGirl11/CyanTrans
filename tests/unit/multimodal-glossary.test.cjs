'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('image OCR result carries a Cyan summary into the image panel', () => {
  const tools = read('src/main/tools-service.cjs');
  const agent = read('src/main/agent/agent-service.cjs');
  const html = read('src/renderer/overlay/overlay.html');
  const js = read('src/renderer/overlay/overlay.js');
  assert.match(agent, /async summarize\(\{ text \}/u);
  assert.match(tools, /summaryError/u);
  assert.match(agent, /总结图片内容、用途和关键信息/u);
  assert.match(html, /id="tool-image-summary"/u);
  assert.match(html, /Cyan 摘要/u);
  assert.match(js, /toolImageSummary/u);
  assert.match(js, /result\.summary \|\| result\.summaryError/u);
});

test('glossary is persisted and injected into the translation system prompt', () => {
  const store = read('src/main/settings-store.cjs');
  const agent = read('src/main/agent/agent-service.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(store, /glossary: \[\]/u);
  assert.match(store, /normalizeGlossary/u);
  assert.match(agent, /如果遇到以下词汇，必须替换为指定译文/u);
  assert.match(agent, /glossaryInstruction/u);
  assert.match(html, /id="glossary-source"/u);
  assert.match(html, /id="glossary-target"/u);
  assert.match(html, /Apple/u);
  assert.match(js, /glossaryEntries/u);
  assert.match(js, /scheduleSettingsSave\(\{ glossary: glossaryEntries \}\)/u);
});

test('fullscreen detector dims the orb to 20 percent and restores on hover', () => {
  const detector = read('src/main/fullscreen-detector.cjs');
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(detector, /GetForegroundWindow/u);
  assert.match(detector, /GetWindowRect/u);
  assert.match(main, /startFullscreenDetector/u);
  assert.match(main, /overlay:fullscreen/u);
  assert.match(preload, /\['fullscreenChange', 'overlay:fullscreen'\]/u);
  assert.match(js, /is-fullscreen-obscured/u);
  assert.match(css, /is-fullscreen-obscured \.orb[\s\S]*?opacity:\s*0\.2/u);
  assert.match(css, /is-fullscreen-obscured \.orb:hover[\s\S]*?opacity:\s*1/u);
});
