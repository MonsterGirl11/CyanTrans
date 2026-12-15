'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('Cyan translation style is persisted and dynamic', () => {
  const store = read('src/main/settings-store.cjs');
  const agent = read('src/main/agent/agent-service.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(store, /translationStyle:\s*'natural'/u);
  assert.match(store, /literal.*natural.*anime/su);
  assert.match(html, /id="translation-style"/u);
  assert.match(html, /严谨直译/u);
  assert.match(html, /口语自然/u);
  assert.match(html, /二次元\/玩梗/u);
  assert.match(js, /translationStyle:\s*el\.translationStyle\?\.value/u);
  assert.match(agent, /STYLE_PROMPTS/u);
  assert.match(agent, /请使用地道、自然的口语化表达/u);
  assert.match(agent, /请使用二次元风格或网络流行语/u);
});

test('local LLM streams token chunks through to the tool panel', () => {
  const agent = read('src/main/agent/agent-service.cjs');
  const tools = read('src/main/tools-service.cjs');
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.match(agent, /onTextChunk: emitChunk/u);
  assert.match(tools, /onToken/u);
  assert.match(main, /tools:translate-stream/u);
  assert.match(preload, /\['translateStream', 'tools:translate-stream'\]/u);
  assert.match(overlay, /cyanBeginToolTextStream/u);
  assert.match(overlay, /cyanApplyToolTextStream/u);
  assert.match(overlay, /is-cyan-streaming/u);
});

test('recent translation card carries a Cyan signature SVG', () => {
  const html = read('src/renderer/settings/settings.html');
  const css = read('src/renderer/settings/settings.css');
  assert.ok((html.match(/class="cyan-mark"/gu) || []).length >= 2);
  assert.match(css, /\.cyan-mark/u);
  assert.match(css, /\.tool-text-output\.is-cyan-streaming/u);
});

test('full open-source compliance disclaimer is present', () => {
  const html = read('src/renderer/settings/settings.html');
  assert.match(html, /免责声明/u);
  assert.match(html, /本软件本身不包含大模型权重文件/u);
  assert.match(html, /AI 翻译结果仅供参考，请勿用于严谨的法律或医疗场景/u);
  assert.match(html, /Apache 2\.0/u);
});
