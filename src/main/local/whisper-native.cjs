'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { buildLocalPaths, resolveLocalDataDir } = require('./paths.cjs');

const WHISPER_MODEL_FILE = 'ggml-tiny.bin';
const WHISPER_MODEL_BYTES = 77691713;
const WHISPER_DOWNLOAD_MIRRORS = [
  `https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/${WHISPER_MODEL_FILE}`,
  `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${WHISPER_MODEL_FILE}`,
];

let nativeBinding = null;
let nativeBindingError = null;

function loadNativeBinding() {
  if (nativeBinding || nativeBindingError) return nativeBinding;
  try {
    // Optional native dependency: absent on non-Windows dev machines or when
    // the prebuilt binary was not shipped.
    nativeBinding = require('@fugood/whisper.node');
  } catch (error) {
    nativeBindingError = error;
    nativeBinding = null;
  }
  return nativeBinding;
}

function whisperModelPath(dataDir) {
  const dir = buildLocalPaths(dataDir || resolveLocalDataDir()).modelsDir;
  return path.join(dir, WHISPER_MODEL_FILE);
}

function whisperModelStatus(dataDir) {
  const modelPath = whisperModelPath(dataDir);
  let size = 0;
  try {
    size = fs.statSync(modelPath).size;
  } catch {
    size = 0;
  }
  return {
    installed: size > 1024 * 1024,
    path: modelPath,
    size,
    expectedBytes: WHISPER_MODEL_BYTES,
    native: Boolean(loadNativeBinding()),
    downloadUrl: WHISPER_DOWNLOAD_MIRRORS[0],
  };
}

function downloadFile(url, target, { onProgress, redirects = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { timeout: 30000 }, (response) => {
      if (
        response.statusCode >= 300 &&
        response.statusCode < 400 &&
        response.headers.location &&
        redirects > 0
      ) {
        response.resume();
        resolve(downloadFile(response.headers.location, target, { onProgress, redirects: redirects - 1 }));
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`HTTP ${response.statusCode}`));
        return;
      }
      const total = Number(response.headers['content-length']) || 0;
      const tempPath = `${target}.download`;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const stream = fs.createWriteStream(tempPath);
      let received = 0;
      response.on('data', (chunk) => {
        received += chunk.length;
        onProgress?.({ received, total });
      });
      response.pipe(stream);
      stream.on('finish', () => {
        stream.close(() => {
          try {
            fs.renameSync(tempPath, target);
            resolve({ bytes: received });
          } catch (error) {
            reject(error);
          }
        });
      });
      stream.on('error', (error) => {
        try {
          fs.unlinkSync(tempPath);
        } catch {
          // Ignore cleanup errors.
        }
        reject(error);
      });
    });
    request.on('timeout', () => request.destroy(new Error('下载超时')));
    request.on('error', reject);
  });
}

async function downloadWhisperModel({ dataDir, onProgress } = {}) {
  const target = whisperModelPath(dataDir);
  if (whisperModelStatus(dataDir).installed) return { path: target, skipped: true };
  let lastError = null;
  for (const url of WHISPER_DOWNLOAD_MIRRORS) {
    try {
      const result = await downloadFile(url, target, { onProgress });
      return { path: target, bytes: result.bytes };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`语音核心下载失败：${lastError?.message || '网络不可用'}`);
}

function resamplePcm16(buffer, fromHz = 24000, toHz = 16000) {
  if (!buffer?.length || fromHz === toHz) return buffer;
  const inputSamples = Math.floor(buffer.length / 2);
  const ratio = fromHz / toHz;
  const outputSamples = Math.max(1, Math.floor(inputSamples / ratio));
  const output = Buffer.alloc(outputSamples * 2);
  for (let index = 0; index < outputSamples; index += 1) {
    const start = Math.floor(index * ratio);
    const end = Math.min(inputSamples, Math.max(start + 1, Math.floor((index + 1) * ratio)));
    let sum = 0;
    for (let sample = start; sample < end; sample += 1) {
      sum += buffer.readInt16LE(sample * 2);
    }
    const value = Math.max(-32768, Math.min(32767, Math.round(sum / (end - start))));
    output.writeInt16LE(value, index * 2);
  }
  return output;
}

function cleanTranscript(text) {
  return String(text || '')
    .replace(/\[(?:BLANK_AUDIO|SILENCE|MUSIC|APPLAUSE|NOISE)[^\]]*\]/giu, ' ')
    .replace(/\((?:music|silence|applause|noise)\)/giu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * whisper.cpp based ASR that ships as a native Node addon instead of a Python
 * engine. It gives every Windows install working speech recognition without
 * requiring Python, torch or Visual C++ runtimes.
 */
class NativeWhisperASR {
  constructor({ dataDir, logger = console } = {}) {
    this.dataDir = dataDir || resolveLocalDataDir();
    this.logger = logger;
    this.context = null;
    this.modelPath = whisperModelPath(this.dataDir);
  }

  async load() {
    const binding = loadNativeBinding();
    if (!binding?.initWhisper) {
      throw new Error(
        '本地语音组件不可用（缺少 whisper 原生模块）。请重新安装青译。',
      );
    }
    const status = whisperModelStatus(this.dataDir);
    if (!status.installed) {
      throw new Error(
        '离线语音核心尚未下载。请打开设置中的模型下载引导，下载语音核心（约 75MB）。',
      );
    }
    this.context = await binding.initWhisper({ filePath: this.modelPath, useGpu: false });
    return { modelPath: this.modelPath };
  }

  async transcribe(pcmBuffer, { language = 'auto', sampleRate = 24000 } = {}) {
    if (!this.context) throw new Error('本地语音核心尚未加载。');
    const pcm16 = resamplePcm16(pcmBuffer, sampleRate, 16000);
    const { promise } = this.context.transcribeData(pcm16, {
      language: language === 'auto' ? 'auto' : language,
      temperature: 0,
      maxThreads: Math.max(2, Math.min(8, require('node:os').cpus().length - 1)),
    });
    const result = await promise;
    return {
      text: cleanTranscript(result?.result || ''),
      language: result?.language || language,
      segments: Array.isArray(result?.segments) ? result.segments.length : 0,
      aborted: Boolean(result?.isAborted),
    };
  }

  async release() {
    const context = this.context;
    this.context = null;
    if (!context) return;
    try {
      await context.release();
    } catch {
      // Best effort.
    }
  }
}

module.exports = {
  NativeWhisperASR,
  WHISPER_MODEL_FILE,
  cleanTranscript,
  downloadWhisperModel,
  nativeWhisperAvailable: () => Boolean(loadNativeBinding()),
  resamplePcm16,
  whisperModelPath,
  whisperModelStatus,
};
