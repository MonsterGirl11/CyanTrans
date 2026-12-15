'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('agent uses the strict translation prompt and target display name', () => {
  const source = read('src/main/agent/agent-service.cjs');
  assert.match(source, /ja: '日本语'/u);
  assert.match(source, /zt: '繁体中文'/u);
  assert.match(source, /la: '拉丁语'/u);
  assert.match(source, /请将以下文本翻译为\$\{targetName\}，只输出翻译结果，不要任何解释/u);
  assert.match(source, /kind === 'ocr'/u);
  assert.match(source, /不要复制原文/u);
  assert.match(source, /untranslated_output/u);
  assert.match(source, /最终译文/u);
  assert.match(source, /你精通多国语言/u);
});

test('tools surface an explicit unsupported/untranslated status', () => {
  const source = read('src/main/tools-service.cjs');
  assert.match(source, /agent_untranslated/u);
  assert.match(source, /Cyan 暂时无法完成.*直译/u);
  assert.match(source, /untranslated_output/u);
});

test('UI error copy is gentle and points at a higher-quality/cloud path', () => {
  const source = read('src/renderer/overlay/overlay.js');
  assert.match(source, /Cyan 暂时无法完成该语言直译/u);
  assert.match(source, /请切换到深度版/u);
  assert.doesNotMatch(source, /本地操作失败，请稍后重试/u);
});

test('engine name comes from runtime status, not a hardcoded Hy-MT2/Qwen label', () => {
  const source = read('src/renderer/settings/settings.js');
  assert.match(source, /let agentRuntimeStatus = null/u);
  assert.match(source, /agentRuntimeStatus\?\.modelLabel/u);
  assert.match(source, /Cyan 智能引擎/u);
  assert.match(source, /INSIGHT_TIPS/u);
  assert.match(source, /Cyan 智能体会对识别结果做纠错与润色/u);
  assert.doesNotMatch(source, /Hy-MT2/u);
});

test('tool panel is above the orb and hides the orb while open', () => {
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(css, /\.tool-panel\s*\{[^}]*z-index:\s*70/u);
  assert.match(css, /\.overlay-root\.tool-open \.orb\s*\{[^}]*visibility:\s*hidden/u);
});
