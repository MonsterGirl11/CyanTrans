'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const http = require('node:http');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const MODEL_TIERS = Object.freeze({
  speed: {
    id: 'speed',
    label: 'Cyan 智能引擎 · 极速版',
    modelName: 'Cyan 智能体核心组件（极速版）',
    file: 'qwen2.5-0.5b-instruct-q4_0.gguf',
    expectedBytes: 428730208,
    minBytes: 400 * 1024 * 1024,
    sha256: '7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed',
    sizeLabel: '约 410MB',
    page: 'https://modelscope.cn/models/Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    urls: [
      'https://hf-mirror.com/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_0.gguf',
      'https://modelscope.cn/models/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/master/qwen2.5-0.5b-instruct-q4_0.gguf',
    ],
  },
  quality: {
    id: 'quality',
    label: 'Cyan 智能引擎 · 深度版',
    modelName: 'Cyan 智能体核心组件（深度版）',
    file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    expectedBytes: 1117320736,
    minBytes: 1000 * 1024 * 1024,
    sha256: '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e',
    sizeLabel: '约 1.1GB',
    page: 'https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF',
    urls: [
      'https://hf-mirror.com/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
      'https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/master/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    ],
  },
});

const DEFAULT_TIER = 'speed';
const INACTIVITY_TIMEOUT_MS = 30000;

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function fileSize(filePath) {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

function contentRangeTotal(header, fallback) {
  const match = /\/(\d+)\s*$/u.exec(String(header || ''));
  return match ? Number(match[1]) : fallback;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}


const RETRYABLE_MOVE_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'EXDEV', 'ENOTEMPTY']);

/**
 * Windows antivirus/indexers often hold a freshly written file for a moment,
 * which makes rename() fail with EPERM. Retry the rename, then fall back to a
 * direct copy so a fully downloaded model is never thrown away.
 */
async function moveFileWithRetry(source, destination, { attempts = 6 } = {}) {
  let lastError = null;
  for (let index = 0; index < attempts; index += 1) {
    await sleep(index === 0 ? 200 : 250 * (index + 1));
    try {
      await fs.promises.rename(source, destination);
      return;
    } catch (error) {
      lastError = error;
      if (!RETRYABLE_MOVE_CODES.has(error.code)) break;
    }
  }
  for (let index = 0; index < 3; index += 1) {
    try {
      await fs.promises.copyFile(source, destination);
      await fs.promises.rm(source, { force: true }).catch(() => {});
      return;
    } catch (error) {
      lastError = error;
      await sleep(400 * (index + 1));
    }
  }
  try {
    await fs.promises.link(source, destination);
    await fs.promises.rm(source, { force: true }).catch(() => {});
    return;
  } catch (error) {
    lastError = lastError || error;
  }
  throw lastError || new Error('无法移动模型文件。');
}

function removeFile(filePath) {
  try {
    fs.rmSync(filePath, { force: true });
  } catch {
    // Best effort; Windows may still hold the file for a moment.
  }
}

/**
 * One HTTP attempt. The caller supplies exactly one mirror. Existing `.part`
 * bytes are resumed with Range. Any network failure rejects without deleting
 * the partial file, so a later mirror or user retry can continue from it.
 */
function downloadAttempt(tier, destination, { signal, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let finishing = false;
    let request = null;
    let stream = null;
    let inactivity = null;
    let offset = fileSize(`${destination}.part`);
    if (offset >= tier.expectedBytes) offset = 0;
    const partPath = `${destination}.part`;
    const total = tier.expectedBytes;

    const fail = (error) => {
      if (settled) return;
      settled = true;
      if (inactivity) clearTimeout(inactivity);
      inactivity = null;
      try {
        request?.destroy();
      } catch {
        // Ignore.
      }
      try {
        stream?.destroy();
      } catch {
        // Ignore.
      }
      reject(error);
    };

    const armInactivity = () => {
      if (inactivity) clearTimeout(inactivity);
      inactivity = setTimeout(() => {
        fail(new Error('模型下载 30 秒没有收到数据，请重试续传或手动导入。'));
      }, INACTIVITY_TIMEOUT_MS);
    };

    const succeed = async () => {
      if (settled || finishing) return;
      finishing = true;
      if (inactivity) clearTimeout(inactivity);
      inactivity = null;
      const finalBytes = fileSize(partPath);
      if (finalBytes !== tier.expectedBytes) {
        finishing = false;
        fail(new Error(`Cyan 核心组件下载不完整：${finalBytes} / ${tier.expectedBytes} 字节。可重试续传。`));
        return;
      }
      if (signal?.aborted) {
        finishing = false;
        fail(new Error('Cyan 核心组件下载已取消。'));
        return;
      }
      try {
        const hash = await sha256File(partPath);
        if (signal?.aborted) {
          finishing = false;
          fail(new Error('Cyan 核心组件下载已取消。'));
          return;
        }
        if (hash !== tier.sha256) {
          removeFile(partPath);
          finishing = false;
          fail(new Error('Cyan 核心组件 SHA-256 校验失败，请重新下载或重新导入。'));
          return;
        }
        removeFile(destination);
        try {
          await moveFileWithRetry(partPath, destination);
        } catch (error) {
          const finalizeError = new Error(
            `核心组件已下载完成，但无法重命名（${error.code || error.message}）。` +
              `文件仍完整保留在：${partPath}。请点击“从本地导入核心组件”选择该文件，` +
              `或手动将其改名为 ${path.basename(destination)}。`,
          );
          finalizeError.code = 'MODEL_FINALIZE_FAILED';
          finalizeError.details = { partPath, destination };
          throw finalizeError;
        }
        settled = true;
        if (inactivity) clearTimeout(inactivity);
        onProgress?.({ phase: 'done', bytes: finalBytes, total, percent: 100, tier: tier.id });
        resolve({ path: destination, bytes: finalBytes, sha256: hash, tier: tier.id });
      } catch (error) {
        finishing = false;
        fail(error);
      }
    };

    const handleResponse = (res) => {
      if (res.statusCode === 416) {
        res.resume();
        fail(new Error('服务器不支持当前续传位置；请取消后重新下载。'));
        return;
      }
      if (res.statusCode !== 200 && res.statusCode !== 206) {
        res.resume();
        fail(new Error(`模型下载失败：HTTP ${res.statusCode}`));
        return;
      }

      // A server that ignores Range must not append duplicate bytes.
      let append = offset > 0 && res.statusCode === 206;
      if (res.statusCode === 200 && offset > 0) {
        offset = 0;
        append = false;
        removeFile(partPath);
      }
      if (append) {
        const startMatch = /\bbytes\s+(\d+)-/iu.exec(String(res.headers['content-range'] || ''));
        if (startMatch && Number(startMatch[1]) !== offset) {
          res.resume();
          fail(new Error('服务器返回的续传区间不一致，请重试。'));
          return;
        }
      }
      let received = append ? offset : 0;
      const length = Number(res.headers['content-length']) || 0;
      const responseTotal = contentRangeTotal(
        res.headers['content-range'],
        length ? received + length : total,
      );
      const streamTotal = Math.max(total, responseTotal || total);

      fs.mkdirSync(path.dirname(destination), { recursive: true });
      stream = fs.createWriteStream(partPath, { flags: append ? 'a' : 'w' });
      stream.on('error', fail);
      armInactivity();
      onProgress?.({
        phase: append ? 'resuming' : 'downloading',
        bytes: received,
        total: streamTotal,
        percent: streamTotal > 0 ? Math.round((received / streamTotal) * 1000) / 10 : null,
        tier: tier.id,
      });

      res.on('data', (chunk) => {
        if (settled) return;
        armInactivity();
        received += chunk.length;
        const canContinue = stream.write(chunk);
        if (!canContinue) {
          res.pause();
          stream.once('drain', () => res.resume());
        }
        onProgress?.({
          phase: 'downloading',
          bytes: received,
          total: streamTotal,
          percent: streamTotal > 0 ? Math.round((received / streamTotal) * 1000) / 10 : null,
          tier: tier.id,
        });
      });
      res.on('aborted', () => fail(new Error('下载连接中断，已保留临时文件，可重试续传。')));
      res.on('error', (error) => fail(error));
      res.on('end', () => {
        if (settled) return;
        stream.end(() => {
          if (signal?.aborted) {
            fail(new Error('Cyan 核心组件下载已取消。'));
            return;
          }
          succeed().catch(fail);
        });
      });
    };

    const requestUrl = (url, redirects = 0) => {
      if (redirects > 5) {
        fail(new Error('模型下载重定向次数过多。'));
        return;
      }
      const headers = {
        'User-Agent': 'CyanTrans/0.34 model-downloader',
        Accept: 'application/octet-stream',
        ...(offset > 0 ? { Range: `bytes=${offset}-` } : {}),
      };
      request = (url.startsWith('http://') ? http : https).get(
        url,
        { headers, timeout: INACTIVITY_TIMEOUT_MS },
        (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            requestUrl(new URL(res.headers.location, url).toString(), redirects + 1);
            return;
          }
          handleResponse(res);
        },
      );
      request.on('timeout', () => request.destroy(new Error('模型下载连接超时。')));
      request.on('error', fail);
    };

    const onAbort = () => {
      fail(new Error('Cyan 核心组件下载已取消。'));
      removeFile(partPath);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    requestUrl(tier.urls[0]);
  });
}

class ModelManager extends EventEmitter {
  constructor({ dataDir, logger = console } = {}) {
    super();
    this.dataDir = path.resolve(dataDir);
    this.logger = logger;
    this.configPath = path.join(this.dataDir, 'active-tier.json');
    this.activeTier = this._loadTier();
    this.task = null;
    this.abortController = null;
  }

  _loadTier() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.configPath, 'utf8').replace(/^\uFEFF/u, ''));
      if (MODEL_TIERS[parsed.tier]) return parsed.tier;
    } catch {
      // Default to the fast tier.
    }
    return DEFAULT_TIER;
  }

  _saveTier(tier) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.configPath, JSON.stringify({ tier }, null, 2), 'utf8');
  }

  getTier(tier = this.activeTier) {
    return MODEL_TIERS[tier] || MODEL_TIERS[DEFAULT_TIER];
  }

  get modelPath() {
    return path.join(this.dataDir, this.getTier().file);
  }

  _tierStatus(tier) {
    const definition = this.getTier(tier);
    const destination = path.join(this.dataDir, definition.file);
    const bytes = fileSize(destination);
    const partialBytes = fileSize(`${destination}.part`);
    return {
      id: definition.id,
      label: definition.label,
      modelName: definition.modelName,
      file: definition.file,
      displayFile: 'cyan-core.gguf',
      quantized: true,
      installed: bytes >= definition.minBytes,
      bytes,
      partialBytes,
      expectedBytes: definition.expectedBytes,
      minBytes: definition.minBytes,
      sizeLabel: definition.sizeLabel,
      license: 'Apache 2.0',
      source: 'Cyan 智能体核心组件',
      page: definition.page,
      sha256: definition.sha256,
    };
  }

  status() {
    const active = this._tierStatus(this.activeTier);
    return {
      ...active,
      tier: this.activeTier,
      modelPath: path.join(this.dataDir, this.getTier().file),
      tiers: Object.keys(MODEL_TIERS).map((tier) => this._tierStatus(tier)),
      downloading: Boolean(this.task),
    };
  }

  setTier(tier) {
    if (!MODEL_TIERS[tier]) throw new Error('未知的 Cyan 核心组件版本。');
    if (this.task) throw new Error('模型下载中不能切换档位，请先取消下载。');
    this.activeTier = tier;
    try {
      this._saveTier(tier);
    } catch (error) {
      // Selection is still valid for this process; a locked-down profile may
      // reject the tiny preference file.
      this.logger?.warn?.(`[cyantrans model] could not persist tier: ${error.message}`);
    }
    return this.status();
  }

  async download(tier = this.activeTier) {
    if (this.task) throw new Error('Cyan 核心组件正在下载中。');
    if (!MODEL_TIERS[tier]) throw new Error('未知的 Cyan 核心组件版本。');
    if (tier !== this.activeTier) this.setTier(tier);
    this.abortController = new AbortController();
    const definition = this.getTier(tier);
    const destination = path.join(this.dataDir, definition.file);
    this.task = (async () => {
      let lastError;
      for (const url of definition.urls) {
        if (this.abortController.signal.aborted) throw new Error('Cyan 核心组件下载已取消。');
        try {
          const partBytes = fileSize(`${destination}.part`);
          this.emit('progress', {
            phase: partBytes > 0 ? 'resuming' : 'connecting',
            bytes: partBytes,
            total: definition.expectedBytes,
            percent: partBytes > 0
              ? Math.round((partBytes / definition.expectedBytes) * 1000) / 10
              : 0,
            tier,
          });
          return await downloadAttempt(
            { ...definition, urls: [url] },
            destination,
            {
              signal: this.abortController.signal,
              onProgress: (payload) => this.emit('progress', payload),
            },
          );
        } catch (error) {
          lastError = error;
          if (this.abortController.signal.aborted) {
            removeFile(`${destination}.part`);
            throw new Error('Cyan 核心组件下载已取消。');
          }
          this.logger?.warn?.(`[cyantrans model] ${url} failed: ${error.message}`);
          await sleep(250);
        }
      }
      throw lastError || new Error('模型下载失败，已保留临时文件；请重试或手动导入。');
    })();
    try {
      return await this.task;
    } finally {
      this.task = null;
      this.abortController = null;
    }
  }

  cancel() {
    this.abortController?.abort();
    const definition = this.getTier();
    const destination = path.join(this.dataDir, definition.file);
    removeFile(`${destination}.part`);
    // A Windows write-stream may hold the partial file for a moment after
    // abort. Retry cleanup so a canceled download never leaves disk usage.
    for (const delay of [250, 1000, 2500]) {
      setTimeout(() => {
        removeFile(`${destination}.part`);
        removeFile(`${destination}.tmp`);
      }, delay).unref?.();
    }
    return true;
  }

  async importFile(sourcePath, tier = this.activeTier) {
    if (!MODEL_TIERS[tier]) throw new Error('未知的 Cyan 核心组件版本。');
    const definition = this.getTier(tier);
    const source = path.resolve(String(sourcePath || ''));
    let stat;
    try {
      stat = fs.statSync(source);
    } catch {
      throw new Error('找不到所选文件，请重新选择。');
    }
    const lowerSource = source.toLowerCase();
    if (!stat.isFile() || !/\.(gguf|part)$/u.test(lowerSource)) {
      throw new Error('请选择 .gguf 核心组件文件（也支持未改名的 .part 下载文件）。');
    }
    // Quantized builds only: reject unquantized fp16/f32 weights that would
    // cost several GB of memory instead of the expected Q4 footprint.
    const basename = path.basename(source).toLowerCase().replace(/\.(gguf|part)$/u, '');
    if (/(fp16|f16|bf16|f32|fp32|full[-_.]?precision|unquantized)/iu.test(basename)) {
      throw new Error('仅支持量化版 (Q4) 组件文件，请勿导入 fp16/f32 全精度模型。');
    }
    if (stat.size !== definition.expectedBytes) {
      throw new Error(
        `Cyan 核心组件大小不符：${stat.size.toLocaleString()} 字节，${definition.label} 应为 ${definition.expectedBytes.toLocaleString()} 字节。`,
      );
    }
    const hash = await sha256File(source);
    if (hash !== definition.sha256) {
      throw new Error('核心组件 SHA-256 校验失败，请从 Cyan 官方组件来源重新下载对应版本。');
    }
    const destination = path.join(this.dataDir, definition.file);
    fs.mkdirSync(this.dataDir, { recursive: true });
    try {
      // Copy straight to the final name: no rename step means AV/indexer locks
      // cannot break the import.
      await fs.promises.copyFile(source, destination);
    } catch (error) {
      throw new Error(`Cyan 核心组件复制失败：${error.message}`);
    }
    this.activeTier = tier;
    this._saveTier(tier);
    return this.status();
  }
}

module.exports = {
  ModelManager,
  MODEL_TIERS,
  DEFAULT_TIER,
  _downloadAttempt: downloadAttempt,
  _moveFileWithRetry: moveFileWithRetry,
};
