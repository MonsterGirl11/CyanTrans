'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('agent accepts installed fallback models and reports fallback usage', () => {
  const source = read('src/main/agent/agent-service.cjs');
  assert.match(source, /fallbackModels = \[\]/u);
  assert.match(source, /fallback: true/u);
  assert.match(source, /fallbackUsed/u);
  assert.match(source, /fallbackModelPath/u);
  assert.match(source, /no usable model file/u);
});

test('main passes installed fallback tiers and allows any installed tier to start', () => {
  const source = read('src/main/main.cjs');
  assert.match(source, /fallbackModels,/u);
  assert.match(source, /hasAnyLocalModel/u);
  assert.match(source, /modelStatus\.tiers/u);
  assert.match(source, /tools:translate-text failed/u);
  assert.match(source, /fallback model used/u);
});

test('tool text result exposes fallback notice and download action', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /id="tool-model-action"/u);
  assert.match(js, /result\.agent\?\.fallbackUsed/u);
  assert.match(js, /Cyan 备用引擎/u);
  assert.match(js, /openAgentModelSettings/u);
  assert.match(js, /^function setToolModelActionVisible/mu);
  assert.doesNotMatch(js, /本地操作失败，请稍后重试/u);
  assert.match(css, /\.tool-error\s*\{[\s\S]*?color:\s*#fcd34d/u);
});

test('settings start flow accepts an installed fallback tier', () => {
  const source = read('src/renderer/settings/settings.js');
  assert.match(source, /tier\) => tier\.installed/u);
  assert.match(source, /已切换到 .*Cyan 备用引擎/u);
  assert.match(source, /agentOpenModelModal/u);
});
