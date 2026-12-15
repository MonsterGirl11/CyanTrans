'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('Cyan chat keeps translation context and previous turns', () => {
  const agent = read('src/main/agent/agent-service.cjs');
  const tools = read('src/main/tools-service.cjs');
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  assert.match(agent, /async chat\(\{ question, context/u);
  assert.match(agent, /用户的新问题/u);
  assert.match(agent, /recentTurns = Array\.isArray\(turns\)/u);
  assert.match(tools, /async chatText/u);
  assert.match(main, /tools:chat/u);
  assert.match(preload, /chatText: \(payload\)/u);
});

test('chat UI renders WeChat-style bubbles and a speak button', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /id="tool-chat-stream"/u);
  assert.match(html, /id="tool-chat-input"/u);
  assert.match(html, /id="tool-speak"/u);
  assert.match(js, /renderToolChatStream/u);
  assert.match(js, /sendToolChat/u);
  assert.match(js, /speakToolTranslation/u);
  assert.match(js, /chatTurns/u);
  assert.match(css, /tool-chat-bubble\.is-user/u);
  assert.match(css, /tool-chat-bubble\.is-cyan/u);
});

test('TTS rate is a persisted 0.5-2x slider and feeds speechSynthesis', () => {
  const store = read('src/main/settings-store.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.match(store, /ttsRate: 1/u);
  assert.match(store, /clamp\(source\.ttsRate, 0\.5, 2/u);
  assert.match(html, /id="tts-rate"/u);
  assert.match(js, /ttsRateValue/u);
  assert.match(overlay, /clamp\(Number\(settings\?\.ttsRate\) \|\| 1, 0\.5, 2\)/u);
});
