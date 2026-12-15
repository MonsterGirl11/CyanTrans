'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('onboarding shows the requested three-step copy', () => {
  const html = read('src/renderer/settings/settings.html');
  assert.match(html, /拖动青色声波球至屏幕边缘，看外语视频时，字幕会自动浮现。/u);
  assert.match(html, /在网页或 Word 中选中任何文字，青译会自动弹出翻译气泡，无需切屏。/u);
  assert.match(html, /所有翻译与语音识别均在本地完成，Cyan 智能体全程保护你的隐私，免交 API 费用。/u);
  assert.match(html, /悬浮即译/u);
  assert.match(html, /划词即译/u);
  assert.match(html, /隐私与 Cyan 智能体/u);
  assert.match(html, /id="feature-tour-skip"/u);
  assert.match(html, /data-complete-label="开始探索"/u);
});

test('onboarding opens on first launch and from the help button', () => {
  const js = read('src/renderer/settings/settings.js');
  assert.match(js, /featureTourSeen/u);
  assert.match(js, /function maybeOpenFeatureTour/u);
  assert.match(js, /function markFeatureTourSeen/u);
  assert.match(js, /el\.helpButton\?\.addEventListener\('click', \(\) => openFeatureTour\(\)\)/u);
  assert.match(js, /maybeOpenFeatureTour\(\)/u);
});

test('onboarding animates with smooth fades', () => {
  const css = read('src/renderer/settings/settings.css');
  assert.match(css, /feature-tour-slide\.is-active/u);
  assert.match(css, /feature-tour:not\(\[hidden\]\) \.feature-tour-card[\s\S]*?animation/u);
  assert.match(css, /onboarding-orb-float/u);
  assert.match(css, /prefers-reduced-motion/u);
});
