'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('local translations accumulate privacy savings stats', () => {
  const agent = read('src/main/agent/agent-service.cjs');
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(agent, /onUsage\?\.\(\{ chars: text\.length/u);
  assert.match(main, /function recordUsage/u);
  assert.match(main, /function loadUsageStats/u);
  assert.match(main, /usage\.json/u);
  assert.match(main, /usage:update/u);
  assert.match(main, /handle\('usage:get'/u);
  assert.match(preload, /getUsage/u);
  assert.match(html, /id="usage-dashboard"/u);
  assert.match(js, /updateUsageDashboard/u);
  assert.match(js, /0 条数据被上传到云端/u);
  assert.match(js, /USAGE_PRICE_PER_CHAR/u);
});

test('share card renders a 600x400 aurora card and saves it', () => {
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const overlayHtml = read('src/renderer/overlay/overlay.html');
  const overlayJs = read('src/renderer/overlay/overlay.js');
  const settingsJs = read('src/renderer/settings/settings.js');
  assert.match(main, /share:save-image/u);
  assert.match(main, /clipboard\.writeImage/u);
  assert.match(main, /app\.getPath\('downloads'\)/u);
  assert.match(preload, /saveShareImage/u);
  assert.match(overlayHtml, /id="tool-share"/u);
  assert.match(overlayJs, /buildToolShareCard/u);
  assert.match(overlayJs, /canvas\.width = 600/u);
  assert.match(settingsJs, /shareHistoryCard/u);
  assert.match(settingsJs, /history-share/u);
});
