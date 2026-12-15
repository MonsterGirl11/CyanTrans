'use strict';

const NATIVE_SAMPLE_RATE = 48000;
const TARGET_SAMPLE_RATE = 24000;
const FRAME_SAMPLES = 2400; // 100 ms at 24 kHz
const RING_SECONDS = 1;

function loadAddon() {
  try {
    // Optional native dependency. Prebuilt N-API binary for win32-x64.
    return require('loopback-capture');
  } catch (error) {
    const wrapped = new Error(
      `原生 WASAPI 模块不可用：${error.message || error}`,
    );
    wrapped.code = 'native_module_unavailable';
    throw wrapped;
  }
}

function friendlyNativeError(error) {
  const message = String(error?.message || error || '未知错误');
  if (/endpoint|device|AUDCLNT|0x8889/iu.test(message)) {
    return new Error(
      `无法打开系统默认播放设备的 WASAPI 回环（${message}）。请确认正在使用扬声器或耳机，并允许应用访问音频设备。`,
    );
  }
  return new Error(`WASAPI 系统音频捕获失败：${message}`);
}

/**
 * Native Windows WASAPI loopback capture.
 *
 * The addon emits 16-bit stereo PCM at 48 kHz, and intentionally never emits
 * digital silence. Realtime translation requires a continuous stream, so this
 * adapter resamples to 24 kHz mono, pads missing samples with silence, and
 * emits exact 100 ms frames on a timer.
 */
class NativeWASAPILoopback {
  constructor({ logger = console } = {}) {
    this.logger = logger;
    this.capture = null;
    this.active = false;
    this.timer = null;
    this.onAudio = null;
    this.onError = null;
    this.byteTail = Buffer.alloc(0);
    this.halfSample = null;
    this.ring = null;
    this.readIndex = 0;
    this.writeIndex = 0;
    this.available = 0;
    this.deliveredFrames = 0;
    this.nonSilentFrames = 0;
    this.lastError = null;
    this.trackLabel = '系统默认播放设备（WASAPI 回环）';
  }

  static isSupported() {
    return process.platform === 'win32' && process.arch === 'x64';
  }

  async start({ onAudio, onError } = {}) {
    if (this.active) throw new Error('WASAPI 回环已在运行。');
    if (!NativeWASAPILoopback.isSupported()) {
      throw new Error('原生 WASAPI 回环仅支持 Windows x64。');
    }
    if (typeof onAudio !== 'function') throw new Error('缺少音频回调。');

    const addon = loadAddon();
    if (!addon?.LoopbackCapture) {
      throw new Error('原生 WASAPI 模块未导出 LoopbackCapture。');
    }

    this.onAudio = onAudio;
    this.onError = typeof onError === 'function' ? onError : null;
    this.byteTail = Buffer.alloc(0);
    this.halfSample = null;
    this.lastError = null;
    this.deliveredFrames = 0;
    this.nonSilentFrames = 0;
    this._resetRing();

    this.capture = new addon.LoopbackCapture();
    this.active = true;
    try {
      this.capture.startSystemAudio((chunk) => this._handleNativeChunk(chunk));
    } catch (error) {
      this.active = false;
      this.capture = null;
      this._resetRing();
      throw friendlyNativeError(error);
    }

    this.timer = setInterval(() => this._tick(), 100);
    this.timer.unref?.();
    return {
      backend: 'wasapi-native',
      sampleRate: TARGET_SAMPLE_RATE,
      channelCount: 1,
      trackLabel: this.trackLabel,
    };
  }

  _resetRing() {
    this.ring = new Float32Array(TARGET_SAMPLE_RATE * RING_SECONDS);
    this.readIndex = 0;
    this.writeIndex = 0;
    this.available = 0;
  }

  _enqueue(sample) {
    if (!this.active) return;
    const size = this.ring.length;
    if (this.available >= size) {
      // Bound latency if the addon briefly outpaces the 100 ms timer.
      this.readIndex = (this.readIndex + 1) % size;
      this.available -= 1;
    }
    this.ring[this.writeIndex] = sample;
    this.writeIndex = (this.writeIndex + 1) % size;
    this.available += 1;
  }

  _handleNativeChunk(chunk) {
    if (!this.active || !chunk || chunk.length === 0) return;
    let buffer = chunk;
    if (this.byteTail.length) {
      buffer = Buffer.concat([this.byteTail, chunk]);
    }

    const usableBytes = buffer.length - (buffer.length % 4);
    for (let offset = 0; offset < usableBytes; offset += 4) {
      const left = buffer.readInt16LE(offset);
      const right = buffer.readInt16LE(offset + 2);
      const mono = (left + right) / 65536;
      if (this.halfSample === null) {
        this.halfSample = mono;
      } else {
        // 48 kHz -> 24 kHz: average two adjacent mono samples.
        this._enqueue((this.halfSample + mono) * 0.5);
        this.halfSample = null;
      }
    }
    this.byteTail =
      usableBytes < buffer.length ? buffer.subarray(usableBytes) : Buffer.alloc(0);
  }

  _tick() {
    if (!this.active || !this.capture) return;

    if (this.capture.lastError) {
      this._fail(friendlyNativeError(this.capture.lastError));
      return;
    }

    const pcm = new Int16Array(FRAME_SAMPLES);
    let sumSquares = 0;
    let peak = 0;
    for (let index = 0; index < FRAME_SAMPLES; index += 1) {
      let sample = 0;
      if (this.available > 0) {
        sample = this.ring[this.readIndex];
        this.readIndex = (this.readIndex + 1) % this.ring.length;
        this.available -= 1;
      }
      const clamped = Math.max(-1, Math.min(1, sample));
      const absolute = Math.abs(clamped);
      if (absolute > peak) peak = absolute;
      sumSquares += clamped * clamped;
      pcm[index] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    }

    const rms = Math.sqrt(sumSquares / FRAME_SAMPLES);
    this.deliveredFrames += 1;
    if (peak > 0.0008) this.nonSilentFrames += 1;
    try {
      this.onAudio?.(Buffer.from(pcm.buffer), rms, 100);
    } catch (error) {
      this.logger?.error?.(`[cyantrans] native loopback consumer failed: ${error.message}`);
    }
  }

  _fail(error) {
    if (!this.active) return;
    this.lastError = error.message;
    this.active = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try {
      this.capture?.stop();
    } catch {
      // Capture already failed.
    }
    this.capture = null;
    this.onError?.(error);
  }

  stop() {
    const hadError = Boolean(this.capture?.lastError);
    this.active = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const capture = this.capture;
    this.capture = null;
    this.onAudio = null;
    this.onError = null;
    this._resetRing();
    this.byteTail = Buffer.alloc(0);
    this.halfSample = null;
    if (!capture) return;
    try {
      capture.stop();
    } catch (error) {
      if (!hadError) throw error;
    }
  }
}

module.exports = {
  NativeWASAPILoopback,
  NATIVE_SAMPLE_RATE,
  TARGET_SAMPLE_RATE,
  FRAME_SAMPLES,
};
