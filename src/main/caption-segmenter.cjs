'use strict';

const SENTENCE_END = /[。！？!?…；;.]/g;
const SOFT_BREAK = /[，,、:：]/g;

function trimCurrent(value) {
  return String(value || '').replace(/^\s+/u, '');
}

/**
 * Assemble append-only transcript deltas into a single active bilingual caption.
 *
 * - Silence (or a long gap in deltas) finalizes the active line.
 * - If the model keeps producing one very long run of speech, the line is split
 *   at a punctuation / whitespace boundary near the character budget.
 * - A short history of recent finalized captions is retained for the rolling
 *   subtitle stack. The history is hard-capped so the overlay cannot grow
 *   without bound.
 */
class CaptionSegmenter {
  constructor({
    maxChars = 96,
    finalizeAfterMs = 1200,
    historyLimit = 4,
    onFinalized = null,
  } = {}) {
    this.maxChars = Math.max(40, Number(maxChars) || 96);
    this.finalizeAfterMs = Math.max(400, Number(finalizeAfterMs) || 1200);
    this.historyLimit = Math.max(1, Math.min(8, Number(historyLimit) || 4));
    this.onFinalized = typeof onFinalized === 'function' ? onFinalized : null;
    this.reset();
  }

  reset(now = Date.now()) {
    this.previous = null;
    this.history = [];
    this.current = { source: '', translation: '', startedAt: now };
    this.lastDeltaAt = now;
    this.silenceStartedAt = now;
    this.speaking = false;
    this.revision = 0;
    this._dirty = false;
  }

  setSpeaking(speaking, now = Date.now()) {
    if (this.speaking === Boolean(speaking)) return;
    this.speaking = Boolean(speaking);
    if (!this.speaking) {
      this.silenceStartedAt = now;
    }
  }

  setFinalizeDelay(milliseconds) {
    this.finalizeAfterMs = Math.max(400, Number(milliseconds) || this.finalizeAfterMs);
  }

  addSourceDelta(text, now = Date.now()) {
    if (!text) return null;
    this.current.source += String(text);
    this._touch(now);
    this._splitIfNeeded(now);
    return this.snapshot();
  }

  addTranslationDelta(text, now = Date.now()) {
    if (!text) return null;
    this.current.translation += String(text);
    this._touch(now);
    this._splitIfNeeded(now);
    return this.snapshot();
  }

  _touch(now) {
    this.lastDeltaAt = now;
    this._dirty = true;
    if (!this.current.startedAt) this.current.startedAt = now;
  }

  _splitIfNeeded(now) {
    if (this.current.translation.length <= this.maxChars) return false;
    const translation = this.current.translation;
    const boundary = findBoundary(translation, this.maxChars);
    const leftTranslation = translation.slice(0, boundary).trim();
    const rightTranslation = trimCurrent(translation.slice(boundary));
    if (!leftTranslation) return false;

    const sourceRatio = translation.length ? boundary / translation.length : 0;
    const sourceBoundary = findSourceBoundary(this.current.source, sourceRatio);
    const leftSource = this.current.source.slice(0, sourceBoundary).trim();
    const rightSource = trimCurrent(this.current.source.slice(sourceBoundary));

    this._pushFinalized({
      source: leftSource,
      translation: leftTranslation,
      finalizedAt: now,
    });
    this.current = {
      source: rightSource,
      translation: rightTranslation,
      startedAt: now,
    };
    this._dirty = true;
    this.revision += 1;
    return true;
  }

  _pushFinalized(entry) {
    this.history.push(entry);
    if (this.history.length > this.historyLimit) {
      this.history.splice(0, this.history.length - this.historyLimit);
    }
    this.previous = this.history.at(-1) || null;
    try {
      this.onFinalized?.(entry);
    } catch {
      // History persistence must never interrupt the translation session.
    }
  }

  hasContent() {
    return Boolean(this.current.source || this.current.translation);
  }

  tick(now = Date.now()) {
    if (!this.hasContent()) {
      this._dirty = false;
      return null;
    }
    if (this.speaking) return null;

    const quietSince = Math.max(this.lastDeltaAt, this.silenceStartedAt || 0);
    if (now - quietSince < this.finalizeAfterMs) return null;
    return this.finalize(now);
  }

  finalize(now = Date.now()) {
    if (!this.hasContent()) return null;
    const source = this.current.source.trim();
    const translation = this.current.translation.trim();
    if (source || translation) {
      this._pushFinalized({
        source,
        translation,
        finalizedAt: now,
      });
      this.revision += 1;
    }
    this.current = { source: '', translation: '', startedAt: now };
    this.silenceStartedAt = now;
    this._dirty = false;
    return this.snapshot();
  }

  snapshot() {
    return {
      revision: this.revision,
      current: { ...this.current },
      previous: this.previous ? { ...this.previous } : null,
      history: this.history.map((entry) => ({ ...entry })),
    };
  }
}

function findBoundary(text, limit) {
  const upper = Math.min(limit, text.length);
  const lower = Math.max(12, Math.floor(upper * 0.55));

  for (const pattern of [SENTENCE_END, SOFT_BREAK]) {
    pattern.lastIndex = 0;
    let match;
    let best = -1;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index >= lower) break;
      if (match.index < upper) best = match.index + match[0].length;
    }
    if (best > 0) return best;
  }

  const space = text.lastIndexOf(' ', upper);
  if (space >= lower) return space + 1;
  return upper;
}

function findSourceBoundary(source, ratio) {
  if (!source) return 0;
  const approximate = Math.round(source.length * Math.min(1, Math.max(0, ratio)));
  if (approximate <= 0) return 0;
  if (approximate >= source.length) return source.length;

  const lower = Math.max(0, approximate - 24);
  const window = source.slice(lower, approximate + 1);
  for (const pattern of [SENTENCE_END, SOFT_BREAK]) {
    pattern.lastIndex = 0;
    let match;
    let boundary = -1;
    while ((match = pattern.exec(window)) !== null) {
      boundary = lower + match.index + match[0].length;
    }
    if (boundary > 0) return boundary;
  }

  const space = source.lastIndexOf(' ', approximate);
  if (space > lower) return space + 1;
  return approximate;
}

module.exports = { CaptionSegmenter, findBoundary };
