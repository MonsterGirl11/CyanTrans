'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('reply suggestions analyze tone and propose three copyable replies', () => {
  const agent = read('src/main/agent/agent-service.cjs');
  const tools = read('src/main/tools-service.cjs');
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  assert.match(agent, /async reply\(\{ source/u);
  assert.match(agent, /分析对方的态度/u);
  assert.match(agent, /3 条中文回复建议/u);
  assert.match(tools, /parseReplySuggestions/u);
  assert.match(tools, /replyText/u);
  assert.match(main, /tools:reply/u);
  assert.match(preload, /replySuggestions/u);
});

test('reply UI shows tone analysis and a list of copyable suggestions', () => {
  const html = read('src/renderer/overlay/overlay.html');
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(html, /id="tool-reply"/u);
  assert.match(html, /id="tool-reply-card"/u);
  assert.match(html, /id="tool-reply-tone"/u);
  assert.match(js, /renderReplyCard/u);
  assert.match(js, /askReplySuggestions/u);
  assert.match(js, /item\.foreign \|\| item\.cn/u);
  assert.match(js, /✅ 已复制/u);
  assert.match(js, /copyText\(text\)/u);
  assert.doesNotMatch(js, /\[item\.cn, item\.foreign\]\.filter\(Boolean\)\.join\(/u);
  assert.match(css, /tool-reply-item/u);
  assert.match(css, /tool-reply-copy\.is-copied/u);
});

test('hold-Alt hover lookup is wired and throttled', () => {
  const service = read('src/main/selection/selection-service.cjs');
  const hover = read('src/main/hover-text.cjs');
  assert.match(service, /altKey !== true/u);
  assert.match(service, /hoverMode = true/u);
  assert.match(service, /_scheduleHoverQuery/u);
  assert.match(service, /lastHoverQueryAt < 350/u);
  assert.match(service, /showResult\(/u);
  assert.match(hover, /AutomationElement/u);
  assert.match(hover, /FromPoint/u);
});
