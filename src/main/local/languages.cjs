'use strict';

/**
 * Languages the local/offline mode can use. This list is deliberately narrower
 * than the OpenAI language list because it depends on installed Qwen packs.
 *
 * `zt` is Qwen' Traditional Chinese code; Whisper only knows `zh`, so the ASR
 * mapping is kept here for documentation and diagnostics.
 */
const LOCAL_LANGUAGES = Object.freeze([
  Object.freeze({ code: 'zh', label: '简体中文', name: 'Chinese', whisper: 'zh' }),
  Object.freeze({ code: 'zt', label: '繁體中文', name: 'Traditional Chinese', whisper: 'zh' }),
  Object.freeze({ code: 'en', label: 'English', name: 'English', whisper: 'en' }),
  Object.freeze({ code: 'ja', label: '日本語', name: 'Japanese', whisper: 'ja' }),
  Object.freeze({ code: 'fr', label: 'Français', name: 'French', whisper: 'fr' }),
  Object.freeze({ code: 'de', label: 'Deutsch', name: 'German', whisper: 'de' }),
  Object.freeze({ code: 'la', label: 'Latina', name: 'Latin', whisper: 'la' }),
  Object.freeze({ code: 'ru', label: 'Русский', name: 'Russian', whisper: 'ru' }),
  Object.freeze({ code: 'ko', label: '한국어', name: 'Korean', whisper: 'ko' }),
]);

const LOCAL_LANGUAGE_CODES = new Set(LOCAL_LANGUAGES.map((language) => language.code));

const DEFAULT_LOCAL_SOURCE_LANGUAGE = 'auto';
const DEFAULT_LOCAL_WHISPER_MODEL = 'tiny';

const LOCAL_WHISPER_MODELS = Object.freeze([
  'tiny',
  'base',
  'small',
  'medium',
  'large',
  'tiny.en',
  'base.en',
  'small.en',
  'medium.en',
]);

const LOCAL_WHISPER_MODEL_OPTIONS = Object.freeze([
  Object.freeze({ value: 'tiny', label: 'tiny · 最快，约 75 MB' }),
  Object.freeze({ value: 'base', label: 'base · 平衡，约 142 MB' }),
  Object.freeze({ value: 'small', label: 'small · 更准，约 466 MB' }),
  Object.freeze({ value: 'medium', label: 'medium · 较慢，约 1.5 GB' }),
  Object.freeze({ value: 'large', label: 'large · 最准最慢，约 2.9 GB' }),
  Object.freeze({ value: 'tiny.en', label: 'tiny.en · 仅英文' }),
  Object.freeze({ value: 'base.en', label: 'base.en · 仅英文' }),
  Object.freeze({ value: 'small.en', label: 'small.en · 仅英文' }),
  Object.freeze({ value: 'medium.en', label: 'medium.en · 仅英文' }),
]);

function isLocalLanguage(code) {
  return LOCAL_LANGUAGE_CODES.has(String(code || '').trim());
}

function localLanguage(code) {
  return LOCAL_LANGUAGES.find((language) => language.code === code) || null;
}

function localLanguageLabel(code) {
  return localLanguage(code)?.label || code;
}

function normalizeLocalLanguage(value, fallback = 'zh') {
  const code = String(value || '').trim().toLowerCase();
  return LOCAL_LANGUAGE_CODES.has(code) ? code : fallback;
}

function normalizeLocalSourceLanguage(value, fallback = DEFAULT_LOCAL_SOURCE_LANGUAGE) {
  const code = String(value || '').trim().toLowerCase();
  if (code === 'auto') return 'auto';
  return LOCAL_LANGUAGE_CODES.has(code) ? code : fallback;
}

function normalizeWhisperModel(value, fallback = DEFAULT_LOCAL_WHISPER_MODEL) {
  const model = String(value || '').trim().toLowerCase();
  return LOCAL_WHISPER_MODELS.includes(model) ? model : fallback;
}

function localDirectionLabel(fromCode, toCode) {
  return `${localLanguageLabel(fromCode)} → ${localLanguageLabel(toCode)}`;
}

module.exports = {
  DEFAULT_LOCAL_SOURCE_LANGUAGE,
  DEFAULT_LOCAL_WHISPER_MODEL,
  LOCAL_LANGUAGES,
  LOCAL_LANGUAGE_CODES,
  LOCAL_WHISPER_MODELS,
  LOCAL_WHISPER_MODEL_OPTIONS,
  isLocalLanguage,
  localLanguage,
  localLanguageLabel,
  localDirectionLabel,
  normalizeLocalLanguage,
  normalizeLocalSourceLanguage,
  normalizeWhisperModel,
};
