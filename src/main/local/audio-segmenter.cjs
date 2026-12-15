'use strict';

const DEFAULT_SAMPLE_RATE = 24000;
const DEFAULT_FRAME_MS = 20;
const DEFAULT_SILENCE_MS = 900;
const DEFAULT_ATTACK_MS = 180;
const DEFAULT_PRE_ROLL_MS = 200;
const DEFAULT_MIN_SEGMENT_MS = 300;
const DEFAULT_MAX_SEGMENT_MS = 12000;
const MIN_THRESHOLD = 0.006;
const MAX_THRESHOLD = 0.08;
const NOISE_FLOOR_CEILING = 0.025;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function frameRms(frame) {
  const samples = Math.floor(frame.length / 2);
  if (!samples) return 0;
  let sum = 0;
  for (let index = 0; index < samples; index += 1) {
    const value = frame.readInt16LE(index * 2) / 32768;
    sum += value * value;
  }
  return Math.sqrt(sum / samples);
}

/**
 * Turn a continuous 24 kHz mono PCM16 stream into utterance-sized segments.
 *
 * This is the local-mode counterpart to the caption VAD: it must hand Whisper
 * complete phrases, so it keeps a short pre-roll, requires an attack window and
 * closes a segment after the configured silence. Long monologues are flushed at
 * `maxSegmentMs` so a single request cannot grow without bound.
 */
class PcmSpeechSegmenter {
  constructor({
    sampleRate = DEFAULT_SAMPLE_RATE,
    frameMs = DEFAULT_FRAME_MS,
    silenceMs = DEFAULT_SILENCE_MS,
    attackMs = DEFAULT_ATTACK_MS,
    preRollMs = DEFAULT_PRE_ROLL_MS,
    minSegmentMs = DEFAULT_MIN_SEGMENT_MS,
    maxSegmentMs = DEFAULT_MAX_SEGMENT_MS,
    minThreshold = MIN_THRESHOLD,
    noiseMultiplier = 3.2,
    noiseFloorCeiling = NOISE_FLOOR_CEILING,
  } = {}) {
    this.sampleRate = Math.max(8000, Number(sampleRate) || DEFAULT_SAMPLE_RATE);
    this.frameMs = clamp(Number(frameMs) || DEFAULT_FRAME_MS, 10, 100);
    this.frameBytes = Math.max(
      2,
      Math.round((this.sampleRate * this.frameMs) / 1000) * 2,
    );
    this.silenceMs = clamp(Number(silenceMs) || DEFAULT_SILENCE_MS, 300, 4000);
    this.attackMs = clamp(Number(attackMs) || DEFAULT_ATTACK_MS, 0, 1000);
    this.preRollFrames = Math.max(0, Math.ceil((Number(preRollMs) || 0) / this.frameMs));
    this.minSegmentMs = clamp(Number(minSegmentMs) || 0, 0, 5000);
    this.maxFrames = Math.max(1, Math.floor((Number(maxSegmentMs) || DEFAULT_MAX_SEGMENT_MS) / this.frameMs));
    this.minThreshold = Number(minThreshold) || MIN_THRESHOLD;
    this.noiseMultiplier = Number(noiseMultiplier) || 3.2;
    this.noiseFloorCeiling = Number(noiseFloorCeiling) || NOISE_FLOOR_CEILING;
    this.reset();
  }

  reset() {
    this.tail = Buffer.alloc(0);
    this.ring = [];
    this.segment = null;
    this.speaking = false;
    this.speechRunMs = 0;
    this.silenceRunMs = 0;
    this.noiseFloor = 0.0015;
    this.totalFrames = 0;
    this.emittedSegments = 0;
  }

  threshold() {
    return clamp(this.noiseFloor * this.noiseMultiplier, this.minThreshold, MAX_THRESHOLD);
  }

  setSilenceMs(value) {
    this.silenceMs = clamp(Number(value) || DEFAULT_SILENCE_MS, 300, 4000);
  }

  get bufferedMs() {
    return this.segment ? this.segment.length * this.frameMs : 0;
  }

  get isSpeaking() {
    return this.speaking;
  }

  /**
   * @param {Buffer} buffer 24 kHz mono PCM16
   * @returns {Buffer[]} zero or more complete utterance segments
   */
  push(buffer) {
    const segments = [];
    if (!buffer || !buffer.length) return segments;

    this.tail = this.tail.length
      ? Buffer.concat([this.tail, buffer])
      : Buffer.from(buffer);

    let offset = 0;
    while (this.tail.length - offset >= this.frameBytes) {
      const frame = this.tail.subarray(offset, offset + this.frameBytes);
      offset += this.frameBytes;
      this._processFrame(frame, segments);
    }
    this.tail = offset > 0 ? this.tail.subarray(offset) : this.tail;
    return segments;
  }

  _chooseNoiseFloor(active, level) {
    if (active) return;
    const target = Math.min(level, this.noiseFloorCeiling);
    const rate = target > this.noiseFloor ? 0.025 : 0.08;
    this.noiseFloor = clamp(
      this.noiseFloor * (1 - rate) + target * rate,
      0.0003,
      this.noiseFloorCeiling,
    );
  }

  _processFrame(frame, segments) {
    this.totalFrames += 1;
    const level = frameRms(frame);
    const active = level >= this.threshold();
    this._chooseNoiseFloor(active, level);

    if (!this.speaking) {
      this.ring.push(Buffer.from(frame));
      if (this.ring.length > this.preRollFrames) {
        this.ring.splice(0, this.ring.length - this.preRollFrames);
      }

      if (active) {
        this.speechRunMs += this.frameMs;
        this.silenceRunMs = 0;
        if (this.speechRunMs >= this.attackMs) {
          this.speaking = true;
          this.silenceRunMs = 0;
          this.segment = this.ring;
          this.ring = [];
        }
      } else {
        this.speechRunMs = 0;
      }
      return;
    }

    this.segment.push(Buffer.from(frame));
    if (active) this.silenceRunMs = 0;
    else this.silenceRunMs += this.frameMs;

    if (this.silenceRunMs >= this.silenceMs) {
      this._finish(segments);
    } else if (this.segment.length >= this.maxFrames) {
      // Keep speaking: the next frames start a continuation segment without
      // dropping the attack window in the middle of a monologue.
      segments.push(Buffer.concat(this.segment));
      this.emittedSegments += 1;
      this.segment = [];
      this.silenceRunMs = 0;
    }
  }

  _finish(segments) {
    const durationMs = this.segment.length * this.frameMs;
    if (durationMs >= this.minSegmentMs) {
      segments.push(Buffer.concat(this.segment));
      this.emittedSegments += 1;
    }
    this.segment = null;
    this.ring = [];
    this.speaking = false;
    this.speechRunMs = 0;
    this.silenceRunMs = 0;
  }

  /**
   * Close the current utterance, e.g. when the user stops the session.
   * @returns {Buffer[]} zero or one trailing segment
   */
  flush() {
    const segments = [];
    if (this.speaking && this.segment && this.segment.length) {
      this._finish(segments);
    } else {
      this.segment = null;
      this.ring = [];
      this.speaking = false;
    }
    this.tail = Buffer.alloc(0);
    return segments;
  }
}

module.exports = {
  DEFAULT_FRAME_MS,
  DEFAULT_MAX_SEGMENT_MS,
  DEFAULT_MIN_SEGMENT_MS,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SILENCE_MS,
  PcmSpeechSegmenter,
  frameRms,
};
