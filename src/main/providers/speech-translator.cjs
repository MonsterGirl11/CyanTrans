'use strict';

const { EventEmitter } = require('node:events');

/**
 * Shared contract for everything that turns audio into subtitle deltas.
 *
 * Event interface (kept compatible with the original OpenAI/demo providers):
 *   - `status`            ({state: 'connecting'|'configuring'|'ready'|'disconnected'|'closed', detail})
 *   - `sourceDelta`       (string)
 *   - `translationDelta`  (string)
 *   - `providerError`     (Error with optional `.code`)
 *
 * Optional additions used by local mode:
 *   - `pivot`             ({pivotUsed, path, from, to}) when Qwen had to relay
 *                         through English because no direct pack is installed.
 *
 * Implementations must never throw from `pushAudio`; fatal problems belong in
 * `providerError`. `start()` may reject after emitting `providerError` so the
 * orchestration layer can move to its error state.
 */
class SpeechTranslator extends EventEmitter {
  constructor() {
    super();
    this.targetLanguage = 'zh';
    this.includeSource = true;
  }

  get engineName() {
    return 'abstract';
  }

  async start() {
    throw new Error('SpeechTranslator.start() must be implemented by a provider.');
  }

  pushAudio() {
    return false;
  }

  async stop() {}

  updateTargetLanguage(language) {
    if (typeof language === 'string' && language) this.targetLanguage = language;
  }

  setIncludeSource(includeSource) {
    this.includeSource = Boolean(includeSource);
  }

  _emitStatus(state, detail = '') {
    this.emit('status', { state, detail });
  }
}

/**
 * Structural assertion used by tests to keep providers interchangeable.
 */
function assertSpeechTranslator(provider, { name = 'provider' } = {}) {
  if (!(provider instanceof EventEmitter)) {
    throw new Error(`${name} must extend EventEmitter.`);
  }
  for (const method of ['start', 'pushAudio', 'stop', 'updateTargetLanguage', 'setIncludeSource']) {
    if (typeof provider[method] !== 'function') {
      throw new Error(`${name} is missing ${method}().`);
    }
  }
  return provider;
}

module.exports = { SpeechTranslator, assertSpeechTranslator };
