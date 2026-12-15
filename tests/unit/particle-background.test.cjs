'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('interactive particle background keeps hard performance caps', () => {
  const js = read('src/renderer/settings/settings.js');
  assert.match(js, /Math\.min\(60/u);
  assert.match(js, /1000 \/ 60/u);
  assert.match(js, /targetCount/u);
  assert.match(js, /setLowPower/u);
  assert.match(js, /Math\.min\(28/u);
  assert.match(js, /pointermove/u);
  assert.match(js, /pointerleave/u);
  assert.match(js, /staticFallback/u);
  assert.match(js, /desynchronized: true/u);
});

test('settings exposes the effects toggle and power saver', () => {
  const store = read('src/main/settings-store.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(store, /backgroundEffects: true/u);
  assert.match(store, /backgroundEffectsLowPower: false/u);
  assert.match(html, /id="background-effects"/u);
  assert.match(html, /id="background-low-power"/u);
  assert.match(html, /启用动态背景特效/u);
  assert.match(html, /省电模式/u);
  assert.match(js, /updateBackgroundEffects/u);
  assert.match(js, /setEnabled/u);
});

test('canvas sits below everything and follows theme colors', () => {
  const css = read('src/renderer/settings/settings.css');
  assert.match(css, /\.aurora-bg\s*\{[\s\S]*?z-index:\s*-1/u);
  assert.match(css, /\.aurora-bg,[\s\S]*?pointer-events:\s*none/u);
  assert.match(css, /--primary-color:\s*#22d3ee/u);
  assert.match(css, /\.aurora-bg\.is-off[\s\S]*?display:\s*none/u);
});
