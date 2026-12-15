'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  SettingsStore,
  sanitizeSettings,
} = require('../../src/main/settings-store.cjs');

// Keep every test artifact inside the repo/workspace. The overnight autonomy
// rules forbid touching the host user's temp/profile directories.
const TEST_TMP = path.join(__dirname, '..', '..', '.tmp-tests');
fs.mkdirSync(TEST_TMP, { recursive: true });
const createdDirs = [];

test.after(() => {
  for (const dir of createdDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  try {
    fs.rmdirSync(TEST_TMP);
  } catch {
    // Another test suite may still be using a file here.
  }
});

async function makeStore({ env = {}, safeStorage } = {}) {
  const dir = fs.mkdtempSync(path.join(TEST_TMP, 'fuyi-settings-'));
  createdDirs.push(dir);
  const storage =
    safeStorage === undefined
      ? {
          isAsyncEncryptionAvailable: async () => true,
          encryptStringAsync: async (value) =>
            Buffer.from(`enc:${value}`, 'utf8'),
          decryptStringAsync: async (buffer) => {
            const value = buffer.toString('utf8');
            if (!value.startsWith('enc:')) throw new Error('bad payload');
            return { result: value.slice(4), shouldReEncrypt: false };
          },
        }
      : safeStorage;
  const store = new SettingsStore({ userDataDir: dir, safeStorage: storage, env });
  await store.initialize();
  return { dir, store };
}

test('sanitizes ranges and enum values', () => {
  const settings = sanitizeSettings({
    audioSource: 'invalid',
    engine: 'invalid',
    targetLanguage: 'xx',
    fontSize: 500,
    backgroundOpacity: 0.1,
    silenceMs: 99999,
    clickThrough: 'yes',
    launchAtLogin: 'yes',
    panelWidth: 9999,
    panelCollapsed: 'no',
    panelOffsetX: 9999,
  });

  assert.equal(settings.audioSource, 'system');
  assert.equal(settings.engine, 'local');
  assert.equal(settings.targetLanguage, 'zh');
  assert.equal(settings.fontSize, 40);
  assert.equal(settings.backgroundOpacity, 0.35);
  assert.equal(settings.silenceMs, 2500);
  assert.equal(settings.clickThrough, false);
  assert.equal(settings.launchAtLogin, false);
  assert.equal(settings.panelWidth, 700);
  assert.equal(settings.panelCollapsed, false);
  assert.equal(settings.panelOffsetX, 320);
});

test('encrypts an API key on disk and never exposes it publicly', async () => {
  const { dir, store } = await makeStore();
  await store.save({ apiKey: 'sk-test-secret', fontSize: 31 });

  const persisted = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
  assert.equal(persisted.includes('sk-test-secret'), false);
  assert.equal(await store.getApiKey(), 'sk-test-secret');
  const publicSettings = store.getPublic();
  assert.equal(publicSettings.hasApiKey, true);
  assert.equal(publicSettings.keySource, 'stored');
  assert.equal('apiKey' in publicSettings, false);
  assert.equal(publicSettings.fontSize, 31);
});

test('environment API key wins and can be identified', async () => {
  const { store } = await makeStore({ env: { OPENAI_API_KEY: 'sk-env' } });
  await store.save({ apiKey: 'sk-stored' });
  assert.equal(await store.getApiKey(), 'sk-env');
  assert.equal(store.getPublic().keySource, 'env');
});

test('clearing a stored key removes it', async () => {
  const { store } = await makeStore();
  await store.save({ apiKey: 'sk-test-secret' });
  const result = await store.save({ clearApiKey: true });
  assert.equal(result.settings.hasApiKey, false);
  assert.equal(await store.getApiKey(), null);
});

test('when secure storage is unavailable the key is session-only', async () => {
  const { dir, store } = await makeStore({
    safeStorage: {
      isAsyncEncryptionAvailable: async () => false,
      encryptStringAsync: async () => {
        throw new Error('must not be called');
      },
      decryptStringAsync: async () => {
        throw new Error('must not be called');
      },
    },
  });
  const result = await store.save({ apiKey: 'sk-temporary' });
  assert.match(result.warning || '', /仅在本次运行中有效/u);
  assert.equal(await store.getApiKey(), 'sk-temporary');
  assert.equal(result.settings.keySource, 'session');
  const persisted = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
  assert.equal(persisted.includes('sk-temporary'), false);
});

test('persists settings across store instances', async () => {
  const { dir, store } = await makeStore();
  await store.save({
    targetLanguage: 'ja',
    fontSize: 33,
    showPrevious: false,
    launchAtLogin: true,
    onboardingSeen: true,
    panelWidth: 540,
    panelCollapsed: true,
    panelOffsetX: 12,
    panelOffsetY: -8,
  });
  const reloaded = new SettingsStore({
    userDataDir: dir,
    safeStorage: {
      isAsyncEncryptionAvailable: async () => false,
    },
    env: {},
  });
  await reloaded.initialize();
  assert.equal(reloaded.getSettings().targetLanguage, 'ja');
  assert.equal(reloaded.getSettings().fontSize, 33);
  assert.equal(reloaded.getSettings().showPrevious, false);
  assert.equal(reloaded.getSettings().launchAtLogin, true);
  assert.equal(reloaded.getSettings().onboardingSeen, true);
  assert.equal(reloaded.getSettings().panelWidth, 540);
  assert.equal(reloaded.getSettings().panelCollapsed, true);
  assert.equal(reloaded.getSettings().panelOffsetX, 12);
  assert.equal(reloaded.getSettings().panelOffsetY, -8);
});

