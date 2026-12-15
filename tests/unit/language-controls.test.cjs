'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('auto source is the default and manual source is preserved', () => {
  const languages = read('src/main/local/languages.cjs');
  const store = read('src/main/settings-store.cjs');
  assert.match(languages, /DEFAULT_LOCAL_SOURCE_LANGUAGE = 'auto'/u);
  assert.match(languages, /normalizeLocalSourceLanguage/u);
  assert.match(store, /normalizeLocalSourceLanguage/u);
  assert.match(store, /localSourceLanguage: normalizeLocalSourceLanguage/u);
});

test('console has a sparkle for auto and a safe gap before the language row', () => {
  const html = read('src/renderer/settings/settings.html');
  const css = read('src/renderer/settings/settings.css');
  assert.match(html, /id="source-language-sparkle"/u);
  assert.match(css, /\.language-trigger\.is-auto \.language-auto-sparkle/u);
  assert.match(css, /\.audio-source-container[\s\S]*?margin-bottom:\s*24px/u);
  assert.match(css, /\.console-source-options[\s\S]*?margin-bottom:\s*24px/u);
  assert.match(css, /\.language-menu[\s\S]*?position:\s*fixed/u);
  assert.match(css, /\.language-menu[\s\S]*?z-index:\s*9999/u);
  assert.match(css, /\.language-menu[\s\S]*?max-height:\s*250px/u);
});

test('source and target selections save immediately and update live', () => {
  const js = read('src/renderer/settings/settings.js');
  const main = read('src/main/main.cjs');
  assert.match(js, /persistLanguagePreference/u);
  assert.match(js, /rect\.bottom \+ 4/u);
  assert.match(js, /getBoundingClientRect\(\)/u);
  assert.match(js, /style\.zIndex = '9999'/u);
  assert.match(js, /localSourceLanguage: code/u);
  assert.match(js, /targetLanguage: code/u);
  assert.match(js, /function currentSourceCode\(\) \{\s*return el\.consoleSourceLanguage\?\.value \|\| 'auto'/u);
  assert.match(main, /translation\.setSourceLanguage/u);
  assert.match(main, /translation\.setTargetLanguage/u);
  assert.match(main, /next\.localWhisperModel !== previous\.localWhisperModel/u);
});

test('Whisper receives auto or the exact manual language', () => {
  const py = read('scripts/local/local_asr.py');
  const provider = read('src/main/providers/local-speech-translator.cjs');
  assert.match(py, /"auto": None/u);
  assert.match(py, /language=WHISPER_LANGUAGE\[from_code\]/u);
  assert.match(provider, /updateSourceLanguage/u);
  assert.match(provider, /detectedLanguage/u);
});


test('live translation service updates source and target without a restart', () => {
  const { TranslationService } = require('../../src/main/translation-service.cjs');
  const service = new TranslationService();
  const seen = {};
  service.provider = {
    updateSourceLanguage(language) { seen.source = language; },
    updateTargetLanguage(language) { seen.target = language; },
  };
  service.setSourceLanguage('auto');
  service.setSourceLanguage('ja');
  service.setTargetLanguage('ko');
  assert.equal(service.localSourceLanguage, 'ja');
  assert.equal(service.targetLanguage, 'ko');
  assert.deepEqual(seen, { source: 'ja', target: 'ko' });
});
