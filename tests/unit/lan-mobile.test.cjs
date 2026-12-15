'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('LAN service serves a hold-to-talk phone page over WebSocket', () => {
  const lan = read('src/main/lan-service.cjs');
  assert.match(lan, /class LanService/u);
  assert.match(lan, /new WebSocketServer/u);
  assert.match(lan, /按住说话/u);
  assert.match(lan, /getUserMedia/u);
  assert.match(lan, /sampleRate: 16000/u);
  assert.match(lan, /ws\.send\(buffer\)/u);
  assert.match(lan, /broadcast\(payload\)/u);
  assert.match(lan, /qrDataUrl/u);
  assert.match(lan, /networkInterfaces/u);
});

test('main relays phone PCM into translation and pushes captions back', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /function computeRms/u);
  assert.match(main, /startLanService/u);
  assert.match(main, /translation\.handleAudio\(buffer, rms, 100\)/u);
  assert.match(main, /lanService\.broadcast\(\{/u);
  assert.match(main, /lan:start/u);
  assert.match(main, /lan:status/u);
  assert.match(main, /lanService\?\.stop\(\)/u);
});

test('settings exposes QR, URL copy and phone status', () => {
  const preload = read('src/preload/app-preload.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(preload, /lanStatus/u);
  assert.match(preload, /lanStart/u);
  assert.match(html, /id="lan-qr"/u);
  assert.match(html, /id="lan-start"/u);
  assert.match(html, /移动端连接/u);
  assert.match(js, /updateLanUi/u);
  assert.match(js, /lanCopy/u);
});
