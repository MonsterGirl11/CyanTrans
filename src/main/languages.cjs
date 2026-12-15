'use strict';

/**
 * Supported target languages. GPT Realtime Translate expects a language tag,
 * and ISO 639-1 codes are the most portable choice. Chinese is sent as `zh`
 * (Simplified output is the default for the model).
 */
const LANGUAGES = Object.freeze([
  { code: 'zh', label: '简体中文', short: '中' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ja', label: '日本語', short: '日' },
  { code: 'ko', label: '한국어', short: '한' },
  { code: 'es', label: 'Español', short: 'ES' },
  { code: 'fr', label: 'Français', short: 'FR' },
  { code: 'de', label: 'Deutsch', short: 'DE' },
  { code: 'pt', label: 'Português', short: 'PT' },
  { code: 'ru', label: 'Русский', short: 'RU' },
  { code: 'it', label: 'Italiano', short: 'IT' },
  { code: 'ar', label: 'العربية', short: 'AR' },
  { code: 'hi', label: 'हिन्दी', short: 'HI' },
  { code: 'th', label: 'ไทย', short: 'TH' },
  { code: 'vi', label: 'Tiếng Việt', short: 'VI' },
  { code: 'id', label: 'Bahasa Indonesia', short: 'ID' },
  { code: 'tr', label: 'Türkçe', short: 'TR' },
  { code: 'nl', label: 'Nederlands', short: 'NL' },
  { code: 'pl', label: 'Polski', short: 'PL' },
  { code: 'uk', label: 'Українська', short: 'UK' },
]);

const LANGUAGE_CODES = new Set(LANGUAGES.map((language) => language.code));

function languageLabel(code) {
  return LANGUAGES.find((language) => language.code === code)?.label || code;
}

module.exports = {
  LANGUAGES,
  LANGUAGE_CODES,
  languageLabel,
};
