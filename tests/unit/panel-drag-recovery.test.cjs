'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('caption error strip is draggable from every non-interactive region', () => {
  const js = read('src/renderer/overlay/overlay.js');
  const css = read('src/renderer/overlay/overlay.css');
  assert.match(js, /function bindPanelDragRegion/u);
  assert.match(js, /bindPanelDragRegion\(el\.panelTop\)/u);
  assert.match(js, /bindPanelDragRegion\(el\.panelError\)/u);
  assert.match(js, /bindPanelDragRegion\(el\.panelActions\)/u);
  assert.match(js, /event\.target\.closest\('button, a, input, textarea, select, \[data-no-drag\]'\)/u);
  assert.match(js, /clamp\(panelInteraction\.rect\.left \+ deltaX, 0, maxLeft\)/u);
  assert.match(css, /\.panel-actions button,[\s\S]*?-webkit-app-region: no-drag/u);
  assert.match(css, /\.panel-error \{\s*cursor: grab/u);
});

test('child stderr reaches main.log under the user data directory', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /function mainLogPath\(\)/u);
  assert.match(main, /'logs', 'main\.log'/u);
  assert.match(main, /for \(const level of \['error', 'warn'\]\)/u);
  assert.match(main, /writeStartupLog\(`\[\$\{level\}\]/u);
  assert.match(main, /fs\.renameSync\(logPath, `\$\{logPath\}\.old`\)/u);
});

test('local engine stalls are announced and can fall back to cloud', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /本地引擎启动较慢/u);
  assert.match(main, /\}, 3000\)/u);
  assert.match(main, /const timeoutMs = 12000/u);
  assert.match(main, /切换到云端备用翻译/u);
  assert.match(main, /remediation === 'timeout'/u);
  assert.match(main, /settingsStore\.save\(\{ engine: 'openai' \}\)/u);
});
