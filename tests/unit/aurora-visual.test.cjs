'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('aurora uses a canvas particle layer with a static fallback', () => {
  const html = read('src/renderer/settings/settings.html');
  const css = read('src/renderer/settings/settings.css');
  const js = read('src/renderer/settings/settings.js');
  assert.match(html, /<canvas class="aurora-canvas" id="aurora-canvas">/u);
  assert.match(html, /class="aurora-focus"/u);
  assert.match(js, /createAuroraController/u);
  assert.match(js, /cores <= 4 \|\| memory <= 4/u);
  assert.match(js, /is-static/u);
  assert.match(js, /1000 \/ 30/u);
  assert.match(js, /fps < 18/u);
  assert.match(css, /\.aurora-bg\.is-canvas \.aurora-blob/u);
  assert.match(css, /\.aurora-bg\.is-static \.aurora-canvas/u);
  assert.match(css, /\.aurora-focus/u);
});

test('orb has a large bloom and live radar rings', () => {
  const html = read('src/renderer/settings/settings.html');
  const css = read('src/renderer/settings/settings.css');
  assert.match(html, /class="console-radar"/u);
  assert.match(css, /\.console-orb::before/u);
  assert.match(css, /console-radar-wave/u);
  assert.match(css, /\.console-orb\.is-stop \.console-radar i/u);
});

test('cards, footer and language chevron match the visual pass', () => {
  const css = read('src/renderer/settings/settings.css');
  assert.match(css, /\.insight-card\s*\{[\s\S]*?backdrop-filter:\s*blur\(18px\)/u);
  assert.match(css, /\.insight-card\s*\{[\s\S]*?rgba\(34, 211, 238, 0\.17\)/u);
  assert.match(css, /\.console-footer-status\s*\{[\s\S]*?rgba\(148, 163, 184, 0\.58\)/u);
  assert.match(css, /\.language-trigger\[aria-expanded="true"\] svg/u);
  assert.match(css, /transform:\s*rotate\(180deg\)/u);
});
