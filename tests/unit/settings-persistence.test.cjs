'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { SettingsStore } = require('../../src/main/settings-store.cjs');

const ROOT = path.join(__dirname, '..', '..');
const TMP = path.join(ROOT, '.tmp-tests');
fs.mkdirSync(TMP, { recursive: true });

function makeStore() {
  const dir = fs.mkdtempSync(path.join(TMP, 'settings-persist-'));
  const store = new SettingsStore({
    userDataDir: dir,
    safeStorage: {
      isAsyncEncryptionAvailable: async () => false,
      decryptStringAsync: async () => null,
    },
    env: {},
  });
  return { dir, store };
}

test('settings persistence no longer creates .tmp files', () => {
  const source = fs.readFileSync(
    path.join(ROOT, 'src', 'main', 'settings-store.cjs'),
    'utf8',
  );
  assert.doesNotMatch(source, /\.tmp`/u);
  assert.match(source, /fs\.writeFileSync\(this\.filePath/u);
  assert.match(source, /SETTINGS_PERSIST_ATTEMPTS = 3/u);
  assert.match(source, /SETTINGS_PERSIST_RETRY_MS = 50/u);
});

test('transient EPERM is retried before succeeding', async () => {
  const { dir, store } = makeStore();
  await store.initialize();
  const original = fs.writeFileSync;
  let calls = 0;
  fs.writeFileSync = function patched(file, ...rest) {
    calls += 1;
    if (calls < 3) {
      const error = new Error('EPERM: operation not permitted, open settings.json');
      error.code = 'EPERM';
      throw error;
    }
    return original.call(fs, file, ...rest);
  };
  try {
    const result = await store.save({ fontSize: 27 });
    assert.equal(calls, 3);
    assert.equal(result.warning, null);
    assert.match(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), /"fontSize": 27/u);
  } finally {
    fs.writeFileSync = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('persistent EPERM returns a friendly warning instead of leaking the raw error', async () => {
  const { dir, store } = makeStore();
  await store.initialize();
  const original = fs.writeFileSync;
  fs.writeFileSync = function patched() {
    const error = new Error('EPERM: operation not permitted, open settings.json');
    error.code = 'EPERM';
    throw error;
  };
  try {
    const result = await store.save({ fontSize: 29 });
    assert.equal(result.settings.fontSize, 29);
    assert.match(result.warning || '', /保存失败，请检查软件权限或稍后重试/u);
    assert.doesNotMatch(result.warning || '', /EPERM|settings\.json/iu);
  } finally {
    fs.writeFileSync = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('renderer debounces range and engine saves by 500ms', () => {
  const js = fs.readFileSync(
    path.join(ROOT, 'src', 'renderer', 'settings', 'settings.js'),
    'utf8',
  );
  assert.match(js, /function scheduleSettingsSave\(patch\)/u);
  assert.match(js, /\}, 500\);/u);
  assert.match(js, /scheduleSettingsSave\(\{ engine: provider \}\)/u);
  assert.match(js, /friendlySettingsMessage/u);
});
