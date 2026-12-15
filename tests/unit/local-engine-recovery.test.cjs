'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('worker client reports real child crash reasons instead of hanging', () => {
  const worker = read('src/main/local/worker-client.cjs');
  const paths = read('src/main/local/paths.cjs');
  assert.match(worker, /bundledWorkerMissingHint/u);
  assert.match(paths, /本地引擎文件缺失/u);
  assert.match(worker, /code: 'worker_missing'/u);
  assert.match(worker, /lifetimeMs/u);
  assert.match(worker, /emit\('crash'/u);
  assert.match(worker, /exited before ready/u);
  assert.match(worker, /VCRUNTIME\|MSVCP\|api-ms-win/u);
  assert.match(worker, /remediation: missingRuntime \? 'vc_redist' : 'repair'/u);
  assert.match(worker, /stderr: this\.stderrTail\.slice\(-8\)/u);
});

test('local translator surfaces stderr and remediation on exit', () => {
  const translator = read('src/main/providers/local-speech-translator.cjs');
  assert.match(translator, /本地引擎进程已退出/u);
  assert.match(translator, /remediation: info\?\.remediation/u);
  assert.match(translator, /remediation: 'model'/u);
  assert.match(translator, /remediation: error\.remediation/u);
});

test('main degrades to lightweight mode and offers a repair guide', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /fallback: runtime\.fallback/u);
  assert.match(main, /已自动切换至轻量级备用引擎/u);
  assert.match(main, /vc_redist\.x64\.exe/u);
  assert.match(main, /下载并修复运行环境/u);
  assert.match(main, /env:open-repair/u);
  assert.match(main, /offerRepairForError/u);
  assert.match(main, /runtime\.fallback = false/u);
});

test('settings shows lightweight status and a repair button', () => {
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  const preload = read('src/preload/app-preload.cjs');
  assert.match(html, /id="local-repair"/u);
  assert.match(js, /openRepair/u);
  assert.match(js, /轻量级模式/u);
  assert.match(js, /语音核心不可用/u);
  assert.match(preload, /openRepair/u);
});

test('missing whisper engine fails fast with lightweight-mode guidance', () => {
  const translator = read('src/main/providers/local-speech-translator.cjs');
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const js = read('src/renderer/settings/settings.js');
  assert.match(translator, /缺少离线语音识别组件/u);
  assert.match(translator, /remediation: 'whisper_missing'/u);
  assert.match(main, /whisper_missing/u);
  assert.match(main, /去下载语音核心/u);
  assert.match(main, /agent:open-model-modal/u);
  assert.match(main, /agent:open-model-modal/u);
  assert.match(preload, /openLocalPanel/u);
  assert.match(js, /openLocalPanel/u);
  assert.match(js, /showConsoleView\(\)/u);
});
