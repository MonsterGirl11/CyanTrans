'use strict';

const { DemoTranslator } = require('./demo-translator.cjs');
const { LocalSpeechTranslator } = require('./local-speech-translator.cjs');
const { OpenAIRealtimeTranslator } = require('./openai-realtime-translator.cjs');

const SUPPORTED_ENGINES = Object.freeze(['auto', 'openai', 'deepseek', 'custom', 'demo', 'local']);
const CLOUD_ENGINES = new Set(['openai', 'deepseek', 'custom']);

/**
 * Single place that maps a resolved engine name to a speech/translation
 * provider. API mode keeps exactly the previous constructor arguments.
 */
function createTranslator({
  engine,
  apiKey = null,
  targetLanguage = 'zh',
  includeSource = true,
  sourceLanguage = 'auto',
  whisperModel = 'tiny',
  skipTranslation = false,
  silenceMs = 900,
  transcriptionModel = 'gpt-4o-transcribe',
  model,
  baseUrl,
  localDataDir,
  pythonPath,
  localScriptPath,
  workerFactory,
  translateText,
  segmenterOptions,
  logger = console,
} = {}) {
  if (engine === 'local') {
    return new LocalSpeechTranslator({
      sourceLanguage,
      targetLanguage,
      whisperModel,
      skipTranslation,
      includeSource,
      silenceMs,
      dataDir: localDataDir,
      pythonPath,
      scriptPath: localScriptPath,
      workerFactory,
      translateText,
      segmenterOptions,
      logger,
    });
  }

  if (engine === 'demo') {
    return new DemoTranslator({ targetLanguage, includeSource });
  }

  if (CLOUD_ENGINES.has(engine)) {
    // All cloud providers use the OpenAI Realtime translation protocol. A
    // custom/DeepSeek endpoint must expose that compatible websocket API.
    return new OpenAIRealtimeTranslator({
      apiKey,
      model,
      targetLanguage,
      includeSource,
      transcriptionModel,
      baseUrl,
      logger,
    });
  }

  throw new Error(`未知的翻译引擎：${engine}`);
}

module.exports = { SUPPORTED_ENGINES, createTranslator };
