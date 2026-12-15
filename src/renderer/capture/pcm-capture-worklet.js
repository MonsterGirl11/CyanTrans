'use strict';

const FRAME_SAMPLES = 2400; // 100 ms at 24 kHz

class CyanTransPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(FRAME_SAMPLES);
    this.offset = 0;
  }

  process(inputs) {
    const channels = inputs[0];
    if (!channels || channels.length === 0) return true;

    const channelCount = channels.length;
    const frameLength = channels[0].length;

    for (let index = 0; index < frameLength; index += 1) {
      let sample = 0;
      for (let channel = 0; channel < channelCount; channel += 1) {
        sample += channels[channel][index] || 0;
      }
      sample /= channelCount;
      this.frame[this.offset] = sample;
      this.offset += 1;

      if (this.offset >= FRAME_SAMPLES) {
        this._publish();
      }
    }

    return true;
  }

  _publish() {
    const pcm = new Int16Array(FRAME_SAMPLES);
    let sumSquares = 0;
    let peak = 0;

    for (let index = 0; index < FRAME_SAMPLES; index += 1) {
      const sample = Math.max(-1, Math.min(1, this.frame[index]));
      const absolute = Math.abs(sample);
      if (absolute > peak) peak = absolute;
      sumSquares += sample * sample;
      pcm[index] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
    }

    const rms = Math.sqrt(sumSquares / FRAME_SAMPLES);
    this.port.postMessage(
      {
        pcm: pcm.buffer,
        rms,
        peak,
        sampleRate: sampleRate,
        frameSamples: FRAME_SAMPLES,
      },
      [pcm.buffer],
    );
    this.offset = 0;
  }
}

registerProcessor('fuyi-pcm-capture', CyanTransPcmCapture);
