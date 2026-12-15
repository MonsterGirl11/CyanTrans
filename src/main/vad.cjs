'use strict';

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * A small energy-based VAD with an adaptive noise floor.
 *
 * The goal is subtitle line splitting, not speaker diarisation. It deliberately
 * errs toward "speech" for continuous media audio so that quiet passages are not
 * chopped up while background noise is still present.
 */
class VoiceActivityDetector {
  constructor({
    silenceMs = 900,
    minThreshold = 0.006,
    noiseMultiplier = 3.2,
    attackMs = 180,
    noiseFloorCeiling = 0.025,
  } = {}) {
    this.silenceMs = silenceMs;
    this.minThreshold = minThreshold;
    this.noiseMultiplier = noiseMultiplier;
    this.attackMs = attackMs;
    this.noiseFloorCeiling = noiseFloorCeiling;
    this.reset();
  }

  reset() {
    this.noiseFloor = 0.0015;
    this.speaking = false;
    this.speechMs = 0;
    this.silenceMsAccumulated = 0;
    this.lastRms = 0;
    this.lastThreshold = this.threshold();
  }

  threshold() {
    return clamp(this.noiseFloor * this.noiseMultiplier, this.minThreshold, 0.08);
  }

  setSilenceMs(value) {
    this.silenceMs = clamp(Number(value) || 900, 300, 4000);
  }

  /**
   * @param {number} rms linear RMS in the 0..1 range
   * @param {number} durationMs duration represented by this measurement
   * @returns {{speaking: boolean, event: 'speech-start'|'speech-end'|null, threshold: number, rms: number}}
   */
  push(rms, durationMs = 100) {
    const level = clamp(Number(rms) || 0, 0, 1);
    const duration = clamp(Number(durationMs) || 100, 10, 1000);
    this.lastRms = level;

    const threshold = this.threshold();
    const active = level >= threshold;

    if (!active) {
      // Learn the room/street noise while nobody is speaking. Rise slowly,
      // fall a little faster so a loud transient does not desensitise the VAD.
      const target = Math.min(level, this.noiseFloorCeiling);
      const rate = target > this.noiseFloor ? 0.025 : 0.08;
      this.noiseFloor = clamp(
        this.noiseFloor * (1 - rate) + target * rate,
        0.0003,
        this.noiseFloorCeiling,
      );
    }

    this.lastThreshold = this.threshold();
    let event = null;

    if (active) {
      this.speechMs += duration;
      this.silenceMsAccumulated = 0;
      if (!this.speaking && this.speechMs >= this.attackMs) {
        this.speaking = true;
        event = 'speech-start';
      }
    } else {
      this.speechMs = 0;
      this.silenceMsAccumulated += duration;
      if (this.speaking && this.silenceMsAccumulated >= this.silenceMs) {
        this.speaking = false;
        event = 'speech-end';
      }
    }

    return {
      speaking: this.speaking,
      event,
      threshold: this.lastThreshold,
      rms: level,
    };
  }
}

module.exports = { VoiceActivityDetector };
