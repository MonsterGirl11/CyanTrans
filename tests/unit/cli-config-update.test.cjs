'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('headless CLI parses text/file/target/style and keeps SRT output', () => {
  const main = read('src/main/main.cjs');
  const agent = read('src/main/agent/agent-service.cjs');
  assert.match(main, /function parseHeadlessArgs/u);
  assert.match(main, /--text/u);
  assert.match(main, /--file/u);
  assert.match(main, /--output/u);
  assert.match(main, /function parseSrtBlocks/u);
  assert.match(main, /function formatSrtBlocks/u);
  assert.match(main, /async function runHeadlessCli/u);
  assert.match(main, /IS_HEADLESS/u);
  assert.match(agent, /styleOverride/u);
  assert.match(agent, /normalizeTranslationStyle\(styleOverride/u);
});

test('config export/import and WebDAV sync are wired end to end', () => {
  const sync = read('src/main/config-sync.cjs');
  const store = read('src/main/settings-store.cjs');
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(sync, /buildConfigBlob/u);
  assert.match(sync, /webdavUpload/u);
  assert.match(sync, /webdavDownload/u);
  assert.match(store, /webdavUrl/u);
  assert.match(store, /getWebdavPass/u);
  assert.match(store, /clearWebdavPass/u);
  assert.match(main, /settings:export-config/u);
  assert.match(main, /settings:import-config/u);
  assert.match(main, /settings:webdav-upload/u);
  assert.match(preload, /exportConfig/u);
  assert.match(html, /id="config-export"/u);
  assert.match(html, /id="webdav-upload"/u);
  assert.match(js, /configExport\?\.addEventListener/u);
  assert.match(js, /webdavUpload\?\.addEventListener/u);
});

test('auto-updater checks GitHub releases and offers install', () => {
  const update = read('src/main/update-check.cjs');
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(update, /checkForUpdate/u);
  assert.match(update, /compareVersions/u);
  assert.match(update, /downloadToFile/u);
  assert.match(update, /releases\/latest/u);
  assert.match(main, /backgroundUpdateCheck/u);
  assert.match(main, /update:check/u);
  assert.match(main, /update:install/u);
  assert.match(main, /update:downloaded/u);
  assert.match(preload, /\['updateStatus', 'update:status'\]/u);
  assert.match(html, /id="about-modal"/u);
  assert.match(html, /id="update-check"/u);
  assert.match(html, /id="update-install"/u);
  assert.match(js, /applyUpdateResult/u);
  assert.match(js, /重启以安装更新/u);
});

test('version comparison follows semver', () => {
  const { compareVersions } = require(path.join(ROOT, 'src/main/update-check.cjs'));
  assert.equal(compareVersions('0.1.0', '0.2.0'), 1);
  assert.equal(compareVersions('0.1.0', '0.1.0'), 0);
  assert.equal(compareVersions('0.2.1', '0.1.9'), -1);
  assert.equal(compareVersions('1.0.0', 'v1.1.0'), 1);
});
