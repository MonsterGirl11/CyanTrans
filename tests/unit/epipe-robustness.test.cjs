'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('main process survives EPIPE on stdout/stderr', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /process\.stdout, process\.stderr\]/u);
  assert.match(main, /error\.code === 'EPIPE'/u);
  assert.match(main, /function safeHeadlessWrite/u);
  assert.match(main, /safeHeadlessWrite\(process\.stdout/u);
  assert.match(main, /Never throw from an error handler/u);
});

test('every child stream carries an EPIPE-tolerant error listener', () => {
  const main = read('src/main/main.cjs');
  const detector = read('src/main/fullscreen-detector.cjs');
  const worker = read('src/main/local/worker-client.cjs');
  const clipboard = read('src/main/selection/clipboard-copy.cjs');
  assert.match(main, /installer stdin error/u);
  assert.match(main, /installer stdout error/u);
  assert.match(detector, /fullscreen detector stdout error/u);
  assert.match(worker, /child\.stdout\.on\('error'/u);
  assert.match(worker, /child\.stderr\.on\('error'/u);
  assert.match(worker, /child\.stdin\.on\?\.\('error'/u);
  assert.match(clipboard, /copy helper stdin/u);
  assert.match(clipboard, /copy helper stdout/u);
  assert.match(clipboard, /copy helper stderr/u);
});
