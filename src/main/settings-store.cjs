'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { LANGUAGE_CODES } = require('./languages.cjs');
const {
  DEFAULT_LOCAL_SOURCE_LANGUAGE,
  DEFAULT_LOCAL_WHISPER_MODEL,
  LOCAL_LANGUAGE_CODES,
  normalizeLocalLanguage,
  normalizeLocalSourceLanguage,
  normalizeWhisperModel,
} = require('./local/languages.cjs');

const SETTINGS_VERSION = 1;
const SETTINGS_PERSIST_ATTEMPTS = 3;
const SETTINGS_PERSIST_RETRY_MS = 50;
const SETTINGS_PERSIST_WARNING = '保存失败，请检查软件权限或稍后重试。';

const DEFAULT_SETTINGS = Object.freeze({
  audioSource: 'system',
  microphoneId: 'default',
  engine: 'local',
  apiBaseUrl: 'https://api.openai.com/v1',
  cloudModel: 'gpt-realtime-translate',
  textModel: 'gpt-4o-mini',
  targetLanguage: 'zh',
  translationStyle: 'natural',
  glossary: [],
  webdavUrl: '',
  webdavUser: '',
  localSourceLanguage: DEFAULT_LOCAL_SOURCE_LANGUAGE,
  localWhisperModel: DEFAULT_LOCAL_WHISPER_MODEL,
  translateSource: true,
  fontSize: 28,
  backgroundOpacity: 0.78,
  backgroundEffects: true,
  backgroundEffectsLowPower: false,
  silenceMs: 900,
  clickThrough: false,
  showPrevious: true,
  displayMode: 'both',
  skipTranslationInSourceMode: false,
  readAloud: false,
  ttsRate: 1,
  agentPolish: true,
  selectionTranslate: true,
  longTextMode: 'expand',
  historyPaused: false,
  historyNoticeSeen: false,
  launchAtLogin: false,
  onboardingSeen: false,
  featureTourSeen: false,
  panelHidden: false,
  shortcutToggleSession: 'CommandOrControl+Shift+Space',
  shortcutCycleDisplayMode: 'CommandOrControl+Shift+M',
  shortcutTogglePanel: 'CommandOrControl+Shift+H',
  panelWidth: 620,
  panelCollapsed: false,
  panelOffsetX: 0,
  panelOffsetY: 0,
});

const AUDIO_SOURCES = new Set(['mic', 'system']);
const ENGINES = new Set(['auto', 'openai', 'deepseek', 'custom', 'demo', 'local']);
const CLOUD_ENGINES = new Set(['openai', 'deepseek', 'custom']);

function normalizeAccelerator(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const text = value.trim().slice(0, 80);
  if (!text || !/^[A-Za-z0-9+_.-]+$/u.test(text)) return fallback;
  return text;
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function normalizeApiBaseUrl(value, fallback) {
  const text = typeof value === 'string' ? value.trim().slice(0, 500) : '';
  if (!text) return fallback;
  try {
    const parsed = new URL(text);
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/u.test(parsed.hostname))) {
      return text.replace(/\/+$/u, '');
    }
  } catch {
    // Fall through to the safe default.
  }
  return fallback;
}

function normalizeCloudModel(value, fallback) {
  const text = typeof value === 'string' ? value.trim().slice(0, 200) : '';
  return /^[A-Za-z0-9._:/-]+$/u.test(text) ? text : fallback;
}

function normalizeGlossary(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const entries = [];
  for (const item of value.slice(0, 60)) {
    if (!item || typeof item !== 'object') continue;
    const source = String(item.source || '').trim().replace(/\s+/gu, ' ').slice(0, 80);
    const target = String(item.target || '').trim().replace(/\s+/gu, ' ').slice(0, 80);
    if (!source || !target) continue;
    const key = source.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ source, target });
  }
  return entries;
}

function sanitizeSettings(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  // This product is local-only in the UI. Any legacy/cloud provider value
  // stored by an older build must not keep making paid API calls.
  const engine = source.engine === 'demo' ? 'demo' : 'local';
  // Local mode adds zt (Traditional Chinese) and la (Latin), which are not
  // valid OpenAI language tags. Validate the target against the active engine.
  const targetLanguages = engine === 'local' ? LOCAL_LANGUAGE_CODES : LANGUAGE_CODES;
  return {
    audioSource: AUDIO_SOURCES.has(source.audioSource)
      ? source.audioSource
      : DEFAULT_SETTINGS.audioSource,
    microphoneId:
      typeof source.microphoneId === 'string' && source.microphoneId.trim()
        ? source.microphoneId.slice(0, 250)
        : DEFAULT_SETTINGS.microphoneId,
    engine,
    apiBaseUrl: normalizeApiBaseUrl(source.apiBaseUrl, DEFAULT_SETTINGS.apiBaseUrl),
    cloudModel: normalizeCloudModel(source.cloudModel, DEFAULT_SETTINGS.cloudModel),
    textModel: normalizeCloudModel(source.textModel, DEFAULT_SETTINGS.textModel),
    targetLanguage: targetLanguages.has(source.targetLanguage)
      ? source.targetLanguage
      : DEFAULT_SETTINGS.targetLanguage,
    translationStyle: ['literal', 'natural', 'anime'].includes(source.translationStyle)
      ? source.translationStyle
      : DEFAULT_SETTINGS.translationStyle,
    glossary: normalizeGlossary(source.glossary),
    webdavUrl: normalizeApiBaseUrl(source.webdavUrl, ''),
    webdavUser:
      typeof source.webdavUser === 'string'
        ? source.webdavUser.trim().slice(0, 200)
        : DEFAULT_SETTINGS.webdavUser,
    localSourceLanguage: normalizeLocalSourceLanguage(
      source.localSourceLanguage,
      DEFAULT_LOCAL_SOURCE_LANGUAGE,
    ),
    localWhisperModel: normalizeWhisperModel(
      source.localWhisperModel,
      DEFAULT_LOCAL_WHISPER_MODEL,
    ),
    translateSource:
      typeof source.translateSource === 'boolean'
        ? source.translateSource
        : DEFAULT_SETTINGS.translateSource,
    fontSize: Math.round(
      clamp(source.fontSize, 18, 40, DEFAULT_SETTINGS.fontSize),
    ),
    backgroundOpacity:
      Math.round(
        clamp(
          source.backgroundOpacity,
          0.35,
          1,
          DEFAULT_SETTINGS.backgroundOpacity,
        ) * 100,
      ) / 100,
    backgroundEffects:
      typeof source.backgroundEffects === 'boolean'
        ? source.backgroundEffects
        : DEFAULT_SETTINGS.backgroundEffects,
    backgroundEffectsLowPower:
      typeof source.backgroundEffectsLowPower === 'boolean'
        ? source.backgroundEffectsLowPower
        : DEFAULT_SETTINGS.backgroundEffectsLowPower,
    silenceMs:
      Math.round(
        clamp(source.silenceMs, 400, 2500, DEFAULT_SETTINGS.silenceMs) / 50,
      ) * 50,
    clickThrough:
      typeof source.clickThrough === 'boolean'
        ? source.clickThrough
        : DEFAULT_SETTINGS.clickThrough,
    showPrevious:
      typeof source.showPrevious === 'boolean'
        ? source.showPrevious
        : DEFAULT_SETTINGS.showPrevious,
    displayMode: ['source', 'both', 'translation'].includes(source.displayMode)
      ? source.displayMode
      : DEFAULT_SETTINGS.displayMode,
    // Translation is always completed locally so 7-day history stays bilingual.
    skipTranslationInSourceMode: false,
    readAloud:
      typeof source.readAloud === 'boolean'
        ? source.readAloud
        : DEFAULT_SETTINGS.readAloud,
    ttsRate:
      Math.round(
        clamp(source.ttsRate, 0.5, 2, DEFAULT_SETTINGS.ttsRate) * 10,
      ) / 10,
    agentPolish:
      typeof source.agentPolish === 'boolean'
        ? source.agentPolish
        : DEFAULT_SETTINGS.agentPolish,
    selectionTranslate:
      typeof source.selectionTranslate === 'boolean'
        ? source.selectionTranslate
        : DEFAULT_SETTINGS.selectionTranslate,
    panelHidden:
      typeof source.panelHidden === 'boolean'
        ? source.panelHidden
        : DEFAULT_SETTINGS.panelHidden,
    longTextMode: ['expand', 'scroll'].includes(source.longTextMode)
      ? source.longTextMode
      : DEFAULT_SETTINGS.longTextMode,
    shortcutToggleSession: normalizeAccelerator(source.shortcutToggleSession, DEFAULT_SETTINGS.shortcutToggleSession),
    shortcutCycleDisplayMode: normalizeAccelerator(source.shortcutCycleDisplayMode, DEFAULT_SETTINGS.shortcutCycleDisplayMode),
    shortcutTogglePanel: normalizeAccelerator(source.shortcutTogglePanel, DEFAULT_SETTINGS.shortcutTogglePanel),
    historyPaused:
      typeof source.historyPaused === 'boolean'
        ? source.historyPaused
        : DEFAULT_SETTINGS.historyPaused,
    historyNoticeSeen:
      typeof source.historyNoticeSeen === 'boolean'
        ? source.historyNoticeSeen
        : DEFAULT_SETTINGS.historyNoticeSeen,
    launchAtLogin:
      typeof source.launchAtLogin === 'boolean'
        ? source.launchAtLogin
        : DEFAULT_SETTINGS.launchAtLogin,
    onboardingSeen:
      typeof source.onboardingSeen === 'boolean'
        ? source.onboardingSeen
        : DEFAULT_SETTINGS.onboardingSeen,
    featureTourSeen:
      typeof source.featureTourSeen === 'boolean'
        ? source.featureTourSeen
        : DEFAULT_SETTINGS.featureTourSeen,
    panelWidth: Math.round(
      clamp(source.panelWidth, 420, 700, DEFAULT_SETTINGS.panelWidth),
    ),
    panelCollapsed:
      typeof source.panelCollapsed === 'boolean'
        ? source.panelCollapsed
        : DEFAULT_SETTINGS.panelCollapsed,
    panelOffsetX: Math.round(
      clamp(source.panelOffsetX, -320, 320, DEFAULT_SETTINGS.panelOffsetX),
    ),
    panelOffsetY: Math.round(
      clamp(source.panelOffsetY, -320, 320, DEFAULT_SETTINGS.panelOffsetY),
    ),
  };
}

class SettingsStore {
  constructor({ userDataDir, safeStorage, env = process.env, filePath }) {
    if (!userDataDir && !filePath) {
      throw new Error('A settings path or user data directory is required.');
    }
    this.filePath = filePath || path.join(userDataDir, 'settings.json');
    this.safeStorage = safeStorage || null;
    this.env = env;
    this.settings = { ...DEFAULT_SETTINGS };
    this.secrets = { apiKey: null, webdavPass: null };
    this.sessionApiKey = null;
    this.persistenceWarning = null;
    this.secureStorageAvailable = false;
    this._initialized = false;
    this._initialization = null;
    this._load();
    this._persistQueue = Promise.resolve();
    this._cleanupStaleTempFiles();
  }

  async initialize() {
    if (this._initialized) return this;
    if (!this._initialization) {
      this._initialization = (async () => {
        try {
          if (this.safeStorage?.isAsyncEncryptionAvailable) {
            this.secureStorageAvailable = Boolean(
              await this.safeStorage.isAsyncEncryptionAvailable(),
            );
          }
        } catch {
          this.secureStorageAvailable = false;
        }
        this._initialized = true;
      })();
    }
    await this._initialization;
    return this;
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === SETTINGS_VERSION) {
        this.settings = sanitizeSettings(parsed.settings);
        if (parsed.secrets && typeof parsed.secrets.apiKey === 'string') {
          this.secrets.apiKey = parsed.secrets.apiKey;
        }
        if (parsed.secrets && typeof parsed.secrets.webdavPass === 'string') {
          this.secrets.webdavPass = parsed.secrets.webdavPass;
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        // A corrupt settings file should not stop the app from starting.
        this.persistenceWarning = '设置文件无法读取，已恢复默认值。';
      }
    }
  }

  getSettings() {
    return { ...this.settings };
  }

  getPublic() {
    const keySource = this.getApiKeySource();
    return {
      ...this.settings,
      hasApiKey: keySource !== 'none',
      keySource,
      keyPersisted: keySource === 'stored' || keySource === 'env',
      secureStorageAvailable: this.secureStorageAvailable,
      persistenceWarning: this.persistenceWarning,
      webdavPassSet: Boolean(this.secrets.webdavPass),
    };
  }

  async getApiKey() {
    await this.initialize();
    const envKey = this.env?.OPENAI_API_KEY;
    if (typeof envKey === 'string' && envKey.trim()) {
      return envKey.trim();
    }
    if (this.sessionApiKey) return this.sessionApiKey;
    if (!this.secrets.apiKey) return null;
    if (!this.secureStorageAvailable || !this.safeStorage?.decryptStringAsync) {
      return null;
    }

    try {
      const encrypted = Buffer.from(this.secrets.apiKey, 'base64');
      const decrypted = await this.safeStorage.decryptStringAsync(encrypted);
      const result = typeof decrypted === 'string' ? decrypted : decrypted?.result;
      if (!result) return null;

      if (decrypted?.shouldReEncrypt && this.safeStorage.encryptStringAsync) {
        try {
          const reEncrypted = await this.safeStorage.encryptStringAsync(result);
          this.secrets.apiKey = reEncrypted.toString('base64');
          await this._persist();
        } catch {
          // The old ciphertext remains valid; re-encryption is opportunistic.
        }
      }
      return result;
    } catch {
      this.persistenceWarning = '已保存的 API Key 无法解密，请在设置中重新填写。';
      return null;
    }
  }

  async getWebdavPass() {
    await this.initialize();
    if (!this.secrets.webdavPass) return null;
    if (!this.secureStorageAvailable || !this.safeStorage?.decryptStringAsync) return null;
    try {
      const encrypted = Buffer.from(this.secrets.webdavPass, 'base64');
      const decrypted = await this.safeStorage.decryptStringAsync(encrypted);
      return typeof decrypted === 'string' ? decrypted : decrypted?.result || null;
    } catch {
      return null;
    }
  }

  getApiKeySource() {
    const envKey = this.env?.OPENAI_API_KEY;
    if (typeof envKey === 'string' && envKey.trim()) return 'env';
    if (this.sessionApiKey) return 'session';
    if (this.secrets.apiKey && this.secureStorageAvailable) return 'stored';
    return 'none';
  }

  /**
   * @param {Record<string, unknown>} patch
   * @returns {Promise<{ settings: ReturnType<SettingsStore['getPublic']>, warning: string | null }>}
   */
  async reset() {
    await this.initialize();
    this.settings = { ...DEFAULT_SETTINGS };
    this.secrets = { apiKey: null, webdavPass: null };
    this.sessionApiKey = null;
    let warning = null;
    try {
      await this._persist();
    } catch (error) {
      this.persistenceWarning = SETTINGS_PERSIST_WARNING;
      warning = SETTINGS_PERSIST_WARNING;
      console.warn(`[青译] settings reset persist failed: ${error.message}`);
    }
    return { settings: this.getPublic(), warning, reset: true };
  }

  async save(patch = {}) {
    await this.initialize();
    const next = sanitizeSettings({ ...this.settings, ...patch });
    let warning = null;

    if (patch.clearApiKey === true) {
      this.secrets.apiKey = null;
      this.sessionApiKey = null;
    }

    if (patch.clearWebdavPass === true) {
      this.secrets.webdavPass = null;
    }

    if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
      const apiKey = patch.apiKey.trim();
      if (this.secureStorageAvailable && this.safeStorage?.encryptStringAsync) {
        try {
          const encrypted = await this.safeStorage.encryptStringAsync(apiKey);
          this.secrets.apiKey = encrypted.toString('base64');
          this.sessionApiKey = null;
        } catch {
          throw new Error('API Key 加密失败，未保存。请检查系统凭据保护是否可用。');
        }
      } else {
        // Never write an API key in plaintext. Keep it in memory for this run only.
        this.sessionApiKey = apiKey;
        this.secrets.apiKey = null;
        warning = '系统安全存储不可用：API Key 仅在本次运行中有效，不会写入磁盘。';
      }
    }

    if (typeof patch.webdavPass === 'string' && patch.webdavPass.trim()) {
      const pass = patch.webdavPass.trim();
      if (this.secureStorageAvailable && this.safeStorage?.encryptStringAsync) {
        try {
          const encrypted = await this.safeStorage.encryptStringAsync(pass);
          this.secrets.webdavPass = encrypted.toString('base64');
        } catch {
          throw new Error('WebDAV 密码加密失败，未保存。');
        }
      } else {
        warning = warning || '系统安全存储不可用：WebDAV 密码未保存。';
      }
    }

    this.settings = next;
    try {
      await this._persist();
    } catch (error) {
      console.warn(`[青译] settings persist failed: ${error.message}`);
      this.persistenceWarning = SETTINGS_PERSIST_WARNING;
      warning = warning || SETTINGS_PERSIST_WARNING;
    }
    return { settings: this.getPublic(), warning };
  }

  _cleanupStaleTempFiles() {
    const directory = path.dirname(this.filePath);
    const prefix = `${path.basename(this.filePath)}.`;
    try {
      for (const name of fs.readdirSync(directory)) {
        if (!name.startsWith(prefix) || !name.endsWith('.tmp')) continue;
        try {
          fs.rmSync(path.join(directory, name), { force: true });
        } catch {
          // A locked stale temp is harmless; keep the new writer path clean.
        }
      }
    } catch {
      // Directory may not exist yet.
    }
  }

  _persist() {
    const task = this._persistQueue.then(
      () => this._persistNow(),
      () => this._persistNow(),
    );
    // Keep the queue alive after a failed write so later saves can retry.
    this._persistQueue = task.catch(() => {});
    return task;
  }

  async _persistNow() {
    const directory = path.dirname(this.filePath);
    const payload = JSON.stringify(
      {
        version: SETTINGS_VERSION,
        settings: this.settings,
        secrets: this.secrets,
      },
      null,
      2,
    );
    let lastError = null;
    // Windows security software often blocks the create-temp-then-rename
    // pattern, especially for *.tmp files. There is only one settings writer in
    // this process, so write directly and retry short-lived locks.
    for (let attempt = 0; attempt < SETTINGS_PERSIST_ATTEMPTS; attempt += 1) {
      try {
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(this.filePath, payload, { encoding: 'utf8', mode: 0o600 });
        this.persistenceWarning = null;
        return;
      } catch (error) {
        lastError = error;
        if (attempt < SETTINGS_PERSIST_ATTEMPTS - 1) {
          await new Promise((resolve) => setTimeout(resolve, SETTINGS_PERSIST_RETRY_MS));
        }
      }
    }
    throw lastError || new Error(SETTINGS_PERSIST_WARNING);
  }

}

module.exports = {
  CLOUD_ENGINES,
  DEFAULT_SETTINGS,
  SETTINGS_VERSION,
  sanitizeSettings,
  SettingsStore,
};




