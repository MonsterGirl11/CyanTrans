'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('all renderer surfaces hide the underlying model name', () => {
  for (const file of [
    'src/renderer/settings/settings.html',
    'src/renderer/overlay/overlay.html',
    'src/renderer/selection/selection.html',
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /Qwen|通义|通义千问/u, file);
  }
});

test('Cyan copy is used for status, loading, failure and download UI', () => {
  const html = read('src/renderer/settings/settings.html');
  const settings = read('src/renderer/settings/settings.js');
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.match(html, /下载 Cyan 智能体核心组件/u);
  assert.match(html, /Cyan 智能引擎 · 极速版/u);
  assert.match(html, /Cyan 智能引擎 · 深度版/u);
  assert.match(html, /Cyan 智能引擎基于开源社区模型/u);
  assert.match(settings, /Cyan 智能引擎 \(深度版\)/u);
  assert.match(settings, /Cyan 智能引擎 \(极速版\)/u);
  assert.match(settings, /Cyan 正在思考/u);
  assert.match(settings, /Cyan 智能体会对识别结果做纠错与润色，并全程保护您的隐私/u);
  assert.match(overlay, /Cyan 暂时无法回答，请检查网络或本地组件/u);
  assert.match(overlay, /Cyan 备用引擎/u);
});

test('Cyan system prompt is installed for the local engine', () => {
  const agent = read('src/main/agent/agent-service.cjs');
  assert.match(agent, /你的名字叫 Cyan/u);
  assert.match(agent, /专属智能体/u);
  assert.match(agent, /只输出译文，不要任何解释/u);
  assert.match(agent, /翻译为【\{目标语言\}】/u);
});

test('backend model files stay real while display file is cyan-core.gguf', () => {
  const manager = read('src/main/agent/model-manager.cjs');
  assert.match(manager, /qwen2\.5-0\.5b-instruct-q4_0\.gguf/u);
  assert.match(manager, /qwen2\.5-1\.5b-instruct-q4_k_m\.gguf/u);
  assert.match(manager, /displayFile: 'cyan-core\.gguf'/u);
});
