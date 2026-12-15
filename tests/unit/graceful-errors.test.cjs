'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('session IPC returns structured friendly errors', () => {
  const main = read('src/main/main.cjs');
  assert.ok(main.includes('function sessionErrorPayload'));
  assert.ok(main.includes("code: modelMissing ? 'MODEL_MISSING' : 'SESSION_START_FAILED'"));
  assert.ok(main.includes('请先下载核心组件，下载完成后即可开始翻译。'));
  assert.ok(main.includes('Error invoking remote method'));
  assert.ok(main.includes("handle('session:start', async (options) => {"));
  assert.ok(main.includes('return sessionErrorPayload(error);'));
  assert.ok(main.includes("handle('session:toggle', async () => {"));
});

test('settings route model failures to the download modal without red toasts', () => {
  const js = read('src/renderer/settings/settings.js');
  assert.ok(js.includes("result.code === 'MODEL_MISSING'"));
  assert.ok(js.includes('function cleanUserMessage'));
  assert.ok(js.includes('toast(message);'));
  const startBlock = js.slice(
    js.indexOf('el.startButton.addEventListener'),
    js.indexOf('el.resetSettingsButton'),
  );
  assert.ok(!/toast\([^)]*,\s*true\)/u.test(startBlock));
});

test('caption panel stays calm while the model is missing', () => {
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.ok(overlay.includes('awaitingModel'));
  assert.ok(overlay.includes('请先在设置中下载 Cyan 核心组件，才能开启实时字幕。'));
  assert.ok(overlay.includes('el.panelError.hidden = !isError || awaitingModel'));
  assert.ok(overlay.includes('openAgentModelSettings'));
  assert.ok(overlay.includes('awaitingModelPrompt || (!awaitingModel'));
});

test('double-clicking the orb snaps it to the nearest screen edge', () => {
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.ok(overlay.includes('function snapOrbToNearestEdge'));
  assert.ok(overlay.includes("edge: 'left', distance: centerX"));
  assert.ok(overlay.includes("el.orb.addEventListener('dblclick'"));
  assert.ok(overlay.includes('enterOrbStealth()'));
});

test('pre-flight checks both the agent and whisper models', () => {
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  assert.ok(main.includes("handle('models:preflight'"));
  assert.ok(main.includes("whisperModelStatus(path.join(app.getPath('userData'), 'local-data'))"));
  assert.ok(main.includes('缺少语音核心（Whisper）'));
  assert.ok(preload.includes('modelsPreflight'));
});

test('overlay blocks session start before IPC and shows a download button', () => {
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.ok(overlay.includes('modelsReadyOrPrompt'));
  assert.ok(overlay.includes('modelsPreflight'));
  assert.ok(overlay.includes('function showModelPrompt'));
  assert.ok(overlay.includes('请先在设置中下载 Cyan 核心组件，才能开启实时字幕。'));
  assert.ok(overlay.includes("el.panelOpenSettings.textContent = awaitingModelPrompt ? '去下载' : '打开设置'"));
  assert.ok(overlay.includes('cleanPanelMessage'));
  assert.ok(overlay.includes("sessionModelMissing"));
});

test('floating orb hides while the main console is visible', () => {
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const overlay = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.ok(main.includes("sendToWindows('console:visible', { visible: true })"));
  assert.ok(main.includes("sendToWindows('console:visible', { visible: false })"));
  assert.ok(preload.includes("'consoleVisible', 'console:visible'"));
  assert.ok(overlay.includes('is-console-open'));
  assert.ok(css.includes('.overlay-root.is-console-open .orb'));
});

test('selection translation never shows an empty cold bubble', () => {
  const tools = read('src/main/tools-service.cjs');
  const selection = read('src/renderer/selection/selection.js');
  assert.ok(tools.includes('function normalizeToolText'));
  assert.ok(tools.includes("replace(/[\\u00a0\\u200b-\\u200d\\ufeff]/gu"));
  assert.ok(tools.includes('empty_translation'));
  assert.ok(selection.includes('翻译引擎未启动，请先在设置中下载 Cyan 核心组件。'));
  assert.ok(!selection.includes('（没有译文）'));
});
