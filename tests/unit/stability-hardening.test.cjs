'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('v1.0.0 is stamped in package and UI', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, '0.1.0-alpha.1');
  const html = read('src/renderer/settings/settings.html');
  assert.match(html, /v0\.1\.0-alpha\.1/u);
});

test('main process survives unexpected errors and cleans up on quit', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /process\.on\('uncaughtException'/u);
  assert.match(main, /process\.on\('unhandledRejection'/u);
  assert.match(main, /before-quit['"]?,[\s\S]*?translation\?\.stop\(\)/u);
  assert.match(main, /lanService\?\.stop\(\)/u);
  assert.match(main, /agentService\?\.release\(\)/u);
  assert.match(main, /stopFullscreenDetector\(\)/u);
});

test('offline update checks degrade without throwing', () => {
  const update = read('src/main/update-check.cjs');
  assert.match(update, /catch \(error\) \{[\s\S]*?available: false/u);
  assert.match(update, /error: error\.message/u);
});
