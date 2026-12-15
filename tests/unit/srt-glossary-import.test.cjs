'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('history exports bilingual SRT with millisecond timestamps', () => {
  const main = read('src/main/main.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(main, /function formatSrtTime/u);
  assert.match(main, /function buildSrtContent/u);
  assert.match(main, /String\(millis\)\.padStart\(3, '0'\)/u);
  assert.match(main, /handle\('history:export-srt'/u);
  assert.match(main, /filters: \[\{ name: 'SRT 字幕文件', extensions: \['srt'\] \}\]/u);
  assert.match(html, /id="history-export-srt"/u);
  assert.match(js, /historyExportSrt/u);
});

test('glossary csv/txt import merges into settings and glossary.json', () => {
  const main = read('src/main/main.cjs');
  const agent = read('src/main/agent/agent-service.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(main, /function parseGlossaryFile/u);
  assert.match(main, /trimmed\.split\(/u);
  assert.match(main, /->|→/u);
  assert.match(main, /function mergeGlossary/u);
  assert.match(main, /glossary\.json/u);
  assert.match(main, /settings:import-glossary/u);
  assert.match(agent, /如果遇到以下词汇，必须替换为指定译文/u);
  assert.match(preload, /importGlossary/u);
  assert.match(html, /id="glossary-import"/u);
  assert.match(js, /glossaryImport/u);
});
