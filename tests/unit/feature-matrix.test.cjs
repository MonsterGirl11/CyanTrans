'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('console shows the four bento feature tiles with the requested copy', () => {
  const html = read('src/renderer/settings/settings.html');
  const css = read('src/renderer/settings/settings.css');
  assert.match(html, /id="feature-selection"/u);
  assert.match(html, /id="feature-screenshot"/u);
  assert.match(html, /id="feature-cinema"/u);
  assert.match(html, /id="feature-cyan"/u);
  assert.match(html, /在网页或 Word 选中文字，自动弹出翻译气泡。/u);
  assert.match(html, /Ctrl\+Alt\+A，框选屏幕区域/u);
  assert.match(html, /鼠标穿透，无打扰看剧/u);
  assert.match(css, /feature-matrix[\s\S]*?repeat\(4, minmax\(0, 1fr\)\)/u);
  assert.match(css, /feature-tile:hover[\s\S]*?translateY\(-3px\)/u);
});

test('tiles and quick actions trigger the real features', () => {
  const js = read('src/renderer/settings/settings.js');
  const preload = read('src/preload/app-preload.cjs');
  const main = read('src/main/main.cjs');
  const overlay = read('src/renderer/overlay/overlay.js');
  assert.match(js, /openTool\('text'\)/u);
  assert.match(js, /triggerScreenshot/u);
  assert.match(js, /toggleCinema/u);
  assert.match(js, /openHistory\(\);[\s\S]*?historyReport/u);
  assert.match(preload, /overlay:open-tool/u);
  assert.match(preload, /screenshot:trigger/u);
  assert.match(preload, /cinema:toggle/u);
  assert.match(main, /activity:report/u);
  assert.match(main, /setActivity\('识别中', '截图识别'\)/u);
  assert.match(main, /overlay:open-tool/u);
  assert.match(overlay, /openImageTool/u);
  assert.match(overlay, /cinemaToggle/u);
  assert.match(overlay, /reportActivity/u);
});

test('footer status follows background activities', () => {
  const js = read('src/renderer/settings/settings.js');
  const html = read('src/renderer/settings/settings.html');
  assert.match(html, /id="qa-text"/u);
  assert.match(html, /id="qa-image"/u);
  assert.match(js, /activityUpdate/u);
  assert.match(js, /payload\.label/u);
  assert.match(js, /updateRuntimeUI\(\)/u);
});
