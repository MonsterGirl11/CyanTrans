'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const {
  TranslationService,
  resolveEngine,
} = require('../../src/main/translation-service.cjs');
const { createTranslator } = require('../../src/main/providers/provider-factory.cjs');
const { DemoTranslator } = require('../../src/main/providers/demo-translator.cjs');
const {
  LocalSpeechTranslator,
} = require('../../src/main/providers/local-speech-translator.cjs');
const {
  OpenAIRealtimeTranslator,
} = require('../../src/main/providers/openai-realtime-translator.cjs');
const { SpeechTranslator, assertSpeechTranslator } = require('../../src/main/providers/speech-translator.cjs');

const TEST_TMP = path.join(__dirname, '..', '..', '.tmp-tests');
fs.mkdirSync(TEST_TMP, { recursive: true });

class FakeProvider extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.audio = [];
    this.stopped = false;
    this.skipTranslation = Boolean(options?.skipTranslation);
    this.pushAudio = this.pushAudio.bind(this);
    this.start = this.start.bind(this);
    this.stop = this.stop.bind(this);
  }

  async start() {
    this.emit('status', { state: 'ready', detail: 'fake ready' });
  }

  pushAudio(buffer) {
    this.audio.push(buffer);
    return true;
  }

  async stop() {
    this.stopped = true;
  }

  updateTargetLanguage(language) {
    this.targetLanguage = language;
  }

  setIncludeSource(value) {
    this.includeSource = value;
  }

  setSkipTranslation(value) {
    this.skipTranslation = Boolean(value);
  }
}

test('local engine ignores API-key state and never falls back to openai', () => {
  assert.equal(resolveEngine('local', false), 'local');
  assert.equal(resolveEngine('local', true), 'local');
  assert.equal(resolveEngine('auto', false), 'local');
  assert.equal(resolveEngine('openai', true), 'openai');
});

test('provider factory builds the right provider without connecting', async () => {
  const local = createTranslator({
    engine: 'local',
    sourceLanguage: 'ja',
    targetLanguage: 'fr',
    whisperModel: 'base',
    dataDir: path.join(TEST_TMP, 'factory-local'),
  });
  assert.ok(local instanceof LocalSpeechTranslator);
  assert.ok(local instanceof SpeechTranslator);
  assert.equal(local.engineName, 'local');
  assert.equal(local.sourceLanguage, 'ja');
  assert.equal(local.whisperModel, 'base');
  assertSpeechTranslator(local, { name: 'local translator' });
  await local.stop();

  const demo = createTranslator({ engine: 'demo', targetLanguage: 'ja' });
  assert.ok(demo instanceof DemoTranslator);
  assert.ok(demo instanceof SpeechTranslator);
  assertSpeechTranslator(demo, { name: 'demo translator' });
  await demo.stop();

  const openai = createTranslator({
    engine: 'openai',
    apiKey: 'sk-test',
    targetLanguage: 'ja',
  });
  assert.ok(openai instanceof OpenAIRealtimeTranslator);
  assert.ok(openai instanceof SpeechTranslator);
  assert.equal(openai.engineName, 'openai');
  assertSpeechTranslator(openai, { name: 'openai translator' });
  await openai.stop();
});

test('source-only skip policy toggles live without restarting a local provider', async () => {
  let provider = null;
  const service = new TranslationService({
    logger: { warn() {}, error() {} },
    providerFactory: (options) => {
      provider = new FakeProvider(options);
      return provider;
    },
  });
  await service.start({
    engine: 'local',
    apiKey: null,
    source: 'mic',
    targetLanguage: 'zh',
    localSourceLanguage: 'en',
    displayMode: 'source',
    skipTranslationInSourceMode: false,
    localDataDir: path.join(TEST_TMP, 'skip-policy'),
  });
  assert.equal(provider.skipTranslation, false);
  assert.equal(service.getStatus().skipTranslationActive, false);

  service.setDisplayMode('both');
  assert.equal(provider.skipTranslation, false);
  assert.equal(service.getStatus().skipTranslationActive, false);

  service.setDisplayMode('source');
  assert.equal(provider.skipTranslation, false);
  assert.equal(service.getStatus().skipTranslationActive, false);
  await service.stop();
});

test('TranslationService passes offline options to the local provider and exposes pivot state', async () => {
  const calls = [];
  let provider = null;
  const service = new TranslationService({
    logger: { warn() {}, error() {} },
    providerFactory: (options) => {
      calls.push(options);
      provider = new FakeProvider(options);
      return provider;
    },
  });

  const audio = Buffer.from([1, 2, 3, 4]);
  await service.start({
    engine: 'local',
    apiKey: null,
    source: 'mic',
    targetLanguage: 'fr',
    localSourceLanguage: 'ja',
    localWhisperModel: 'base',
    localDataDir: path.join(TEST_TMP, 'service-local'),
    includeSource: true,
    silenceMs: 500,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].engine, 'local');
  assert.equal(calls[0].sourceLanguage, 'ja');
  assert.equal(calls[0].whisperModel, 'base');
  assert.equal(calls[0].localDataDir, path.join(TEST_TMP, 'service-local'));
  assert.equal(calls[0].apiKey, null);

  const status = service.getStatus();
  assert.equal(status.engine, 'local');
  assert.equal(status.local, true);
  assert.equal(status.sourceLanguage, 'ja');
  assert.equal(status.localWhisperModel, 'base');
  assert.equal(status.pivotUsed, false);
  assert.equal(status.state, 'live');

  service.handleAudio(audio, 0.4, 100);
  assert.equal(provider.audio.length, 1);
  assert.deepEqual(provider.audio[0], audio);

  provider.emit('pivot', { pivotUsed: true, path: ['ja', 'en', 'fr'] });
  assert.equal(service.getStatus().pivotUsed, true);
  assert.deepEqual(service.getStatus().pivotPath, ['ja', 'en', 'fr']);

  service.setSilenceMs(700);
  assert.equal(provider.options.silenceMs, 500, 'constructor options stay immutable');
  service.setTargetLanguage('de');
  assert.equal(provider.targetLanguage, 'de');
  assert.equal(service.getStatus().pivotUsed, false);

  await service.stop();
  assert.equal(provider.stopped, true);
  assert.equal(service.getStatus().engine, null);
});

test('explicit API mode selects OpenAI only with a key; auto stays local', async () => {
  const calls = [];
  const service = new TranslationService({
    logger: { warn() {}, error() {} },
    providerFactory: (options) => {
      calls.push(options.engine);
      return new FakeProvider(options);
    },
  });

  await assert.rejects(service.start({ engine: 'openai', apiKey: null }), /API Key/u);
  assert.deepEqual(calls, []);
  await service.stop();

  await service.start({ engine: 'auto', apiKey: 'sk-test' });
  assert.deepEqual(calls, ['local']);
  await service.stop();

  await service.start({ engine: 'auto', apiKey: null });
  assert.deepEqual(calls, ['local', 'local']);
  await service.stop();
});

