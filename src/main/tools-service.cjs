'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_TEXT_CHARS = 20000;
const CLOUD_ENGINES = new Set(['openai', 'deepseek', 'custom']);

class ToolsError extends Error {
  constructor(message, code = 'tools_error', details = null) {
    super(message);
    this.name = 'ToolsError';
    this.code = code;
    this.details = details;
  }
}

function mimeForPath(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.bmp') return 'image/bmp';
  return 'image/jpeg';
}

function chatEndpoint(baseUrl) {
  const text = String(baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/u, '');
  if (/\/chat\/completions$/u.test(text)) return text;
  return `${text}/chat/completions`;
}

async function cloudChat({ apiKey, baseUrl, model, messages, timeoutMs = 60000 }) {
  if (!apiKey) throw new ToolsError('未配置云端 API Key。', 'cloud_key_missing');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(chatEndpoint(baseUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: model || 'gpt-4o-mini', messages, temperature: 0.1 }),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = payload?.error?.message || `HTTP ${response.status}`;
      throw new ToolsError(`云端接口返回错误：${detail}`, 'cloud_http_error');
    }
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new ToolsError('云端接口没有返回文本。', 'cloud_empty');
    }
    return content.trim();
  } catch (error) {
    if (error instanceof ToolsError) throw error;
    if (error?.name === 'AbortError') throw new ToolsError('云端请求超时。', 'cloud_timeout');
    throw new ToolsError(`无法连接云端接口：${error.message}`, 'cloud_network');
  } finally {
    clearTimeout(timer);
  }
}

function normalizeToolText(value) {
  return String(value || '')
    .replace(/[\u00a0\u200b-\u200d\ufeff]/gu, ' ')
    .replace(/[\r\n\t]+/gu, ' ')
    .replace(/\s{2,}/gu, ' ')
    .trim();
}

class ToolsService {
  constructor({ getSettings, getApiKey, getAgent, dataDir, assetsDir, logger = console }) {
    this.getSettings = getSettings;
    this.getApiKey = getApiKey;
    this.getAgent = getAgent;
    this.dataDir = dataDir;
    this.assetsDir = assetsDir;
    this.logger = logger;
    this.worker = null;
    this.workerPromise = null;
    this.lastAgentError = null;
  }

  _settings() {
    return this.getSettings?.() || {};
  }

  _ocrLangPath() {
    return path.join(this.assetsDir, 'ocr-tessdata');
  }

  ocrStatus() {
    const langPath = this._ocrLangPath();
    const hasEngine = (() => {
      try {
        require.resolve('tesseract.js');
        return true;
      } catch {
        return false;
      }
    })();
    const languages = ['eng', 'chi_sim'].filter((code) =>
      fs.existsSync(path.join(langPath, `${code}.traineddata.gz`)),
    );
    return {
      available: hasEngine && languages.length > 0,
      engine: 'tesseract.js',
      languages,
      langPath,
    };
  }

  async _ocrWorker() {
    const status = this.ocrStatus();
    if (!status.available) {
      throw new ToolsError(
        'Cyan 识别核心尚未就绪。请重新安装应用或下载识别核心。',
        'ocr_model_missing',
        status,
      );
    }
    if (this.worker) return this.worker;
    if (!this.workerPromise) {
      this.workerPromise = (async () => {
        const { createWorker } = require('tesseract.js');
        const worker = await createWorker(status.languages.join('+'), 1, {
          langPath: status.langPath,
          gzip: true,
          cachePath: path.join(this.dataDir || this.assetsDir, 'ocr-cache'),
          logger: () => {},
        });
        this.worker = worker;
        return worker;
      })().catch((error) => {
        this.workerPromise = null;
        throw new ToolsError(`本地 OCR 启动失败：${error.message}`, 'ocr_start_failed');
      });
    }
    return this.workerPromise;
  }

  async _translateWithAgent(source, targetLanguage, sourceLanguage, kind = 'text', { onToken } = {}) {
    const agent = this.getAgent?.();
    if (!agent) return null;
    this.lastAgentError = null;
    try {
      const result = await agent.translate({
        source,
        targetLanguage,
        sourceLanguage,
        kind,
        onTextChunk: typeof onToken === 'function' ? onToken : undefined,
      });
      if (!result?.available || !result.translation) return null;
      return result;
    } catch (error) {
      this.lastAgentError = error;
      this.logger?.error?.(
        `[cyantrans][tools] agent translate failed: ${error.code || error.name || 'error'}: ${error.message}`,
        error.stack || error,
      );
      return null;
    }
  }

  async translateText(rawText, { skipAgent = false, onToken } = {}) {
    const text = String(rawText || '').trim();
    if (!text) throw new ToolsError('请输入需要翻译的文本。', 'text_empty');
    if (text.length > MAX_TEXT_CHARS) {
      throw new ToolsError(`文本过长（最多 ${MAX_TEXT_CHARS} 字）。`, 'text_too_long');
    }
    const settings = this._settings();
    const targetLanguage = settings.targetLanguage || 'zh';
    if (settings.engine === 'local') {
      const sourceLanguage = settings.localSourceLanguage || 'en';
      if (sourceLanguage === targetLanguage) {
        return { source: text, translation: text, engine: 'local', targetLanguage, sourceLanguage };
      }
      const agentResult = skipAgent
        ? null
        : await this._translateWithAgent(text, targetLanguage, sourceLanguage, 'text', { onToken });
      if (!agentResult) {
        const agentStatus = this.getAgent?.()?.getStatus?.() || null;
        const untranslated = this.lastAgentError?.code === 'untranslated_output';
        const targetName =
          this.lastAgentError?.details?.targetName || targetLanguage || '目标语言';
        const reason = untranslated
          ? 'agent_untranslated'
          : agentStatus?.fallbackUsed
            ? 'agent_unavailable'
            : this.lastAgentError
              ? 'agent_error'
              : 'agent_model_missing';
        const message = untranslated
          ? `Cyan 暂时无法完成${targetName}直译。请切换到 Cyan 深度版或云端 API。`
          : agentStatus?.fallbackUsed
            ? 'Cyan 暂时无法回答，请检查网络或本地组件。'
            : 'Cyan 智能引擎尚未就绪。请先在设置中下载或导入核心组件。';
        this.logger?.error?.(
          `[cyantrans][tools] text translation unavailable (${reason})`,
          {
            status: agentStatus,
            lastError: this.lastAgentError?.message || null,
            textLength: text.length,
          },
        );
        throw new ToolsError(message, reason, {
          status: agentStatus,
          lastError: this.lastAgentError?.message || null,
        });
      }
      const fallbackUsed = Boolean(agentResult.fallbackUsed);
      const notice = fallbackUsed
        ? `当前核心组件未就绪，本次已使用 ${agentResult.modelLabel || 'Cyan 备用引擎'}。`
        : null;
      if (fallbackUsed) {
        this.logger?.warn?.(
          `[cyantrans][tools] primary model missing; using fallback ${agentResult.modelLabel || ''}`,
        );
      }
      return {
        source: text,
        translation: agentResult.translation,
        engine: 'local-agent',
        targetLanguage,
        sourceLanguage,
        agent: {
          engine: agentResult.engine,
          degraded: fallbackUsed,
          fallbackUsed,
          modelLabel: agentResult.modelLabel || null,
          notice,
        },
      };
    }
    if (settings.engine === 'demo') {
      return { source: text, translation: text, engine: 'demo', targetLanguage };
    }
    if (!CLOUD_ENGINES.has(settings.engine)) {
      throw new ToolsError('当前引擎不支持文本翻译。', 'engine_unsupported');
    }
    const apiKey = await this.getApiKey?.();
    const translation = await cloudChat({
      apiKey,
      baseUrl: settings.apiBaseUrl,
      model: settings.textModel || 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content:
            'You are a precise translator. Translate the user text into the requested target language. Return only the translated text, without quotes, explanations or markdown.',
        },
        {
          role: 'user',
          content: `Target language: ${targetLanguage}\n\n${text}`,
        },
      ],
    });
    return {
      source: text,
      translation,
      engine: settings.engine,
      targetLanguage,
      sourceLanguage: 'auto',
    };
  }

  async translateSelection(rawText) {
    const text = normalizeToolText(rawText);
    if (!text) throw new ToolsError('没有可翻译的文本。', 'text_empty');
    if (text.length > 1200) throw new ToolsError('选中文本过长，请缩短后重试。', 'text_too_long');
    const settings = this._settings();
    const sourceLanguage = /[\u3400-\u9fff]/u.test(text) ? 'zh' : (settings.localSourceLanguage || 'en');
    let targetLanguage = settings.targetLanguage || 'zh';
    if (sourceLanguage === targetLanguage) {
      targetLanguage = sourceLanguage === 'zh' ? 'en' : 'zh';
    }
    const agentResult = await this._translateWithAgent(
      text,
      targetLanguage,
      sourceLanguage,
      'selection',
    );
    if (!agentResult) {
      throw new ToolsError(
        '翻译引擎未启动，请先在设置中下载 Cyan 核心组件。',
        'agent_model_missing',
      );
    }
    const translation = normalizeToolText(agentResult.translation);
    if (!translation) {
      throw new ToolsError('Cyan 这次没有生成译文，请重试或换一段文字。', 'empty_translation');
    }
    return {
      source: text,
      translation,
      engine: 'local-agent',
      sourceLanguage,
      targetLanguage,
      agent: { engine: agentResult.engine, degraded: false },
    };
  }

  async explainText(payload = {}) {
    const source = String(payload?.source || payload || '').trim();
    if (!source) throw new ToolsError('请输入需要解释的文本。', 'text_empty');
    if (source.length > MAX_TEXT_CHARS) {
      throw new ToolsError(`文本过长（最多 ${MAX_TEXT_CHARS} 字）。`, 'text_too_long');
    }
    const agent = this.getAgent?.();
    if (!agent) throw new ToolsError('Cyan 暂时无法回答，请检查网络或本地组件。', 'agent_unavailable');
    const settings = this._settings();
    try {
      const result = await agent.explain({
        source,
        targetLanguage: settings.targetLanguage || 'zh',
        sourceLanguage: settings.localSourceLanguage || 'auto',
      });
      if (!result?.available || !result.explanation) {
        throw new ToolsError('Cyan 暂时无法回答，请检查网络或本地组件。', 'agent_unavailable');
      }
      return {
        source,
        explanation: result.explanation,
        engine: result.engine || 'Cyan',
      };
    } catch (error) {
      if (error instanceof ToolsError) throw error;
      this.logger?.error?.(`[cyantrans][tools] explain failed: ${error.message}`);
      throw new ToolsError('Cyan 暂时无法回答，请检查网络或本地组件。', 'agent_unavailable');
    }
  }

  parseReplySuggestions(raw) {
    const text = String(raw || '');
    const toneMatch = text.match(/态度\s*[:：]\s*(.+)/u);
    const tone = toneMatch ? toneMatch[1].trim().slice(0, 60) : '';
    const suggestions = [];
    const cnMatches = [...text.matchAll(/\d+[.、]\s*中文\s*[:：]\s*(.+)/gu)];
    const foreignMatches = [...text.matchAll(/外文\s*[:：]\s*(.+)/gu)];
    for (let index = 0; index < Math.max(cnMatches.length, foreignMatches.length); index += 1) {
      const cn = cnMatches[index]?.[1]?.trim() || '';
      const foreign = foreignMatches[index]?.[1]?.trim() || '';
      if (cn || foreign) suggestions.push({ cn, foreign });
    }
    return { tone, suggestions, raw: text };
  }

  async replyText(payload = {}) {
    const source = String(payload?.source || '').trim();
    if (!source) throw new ToolsError('没有可回复的原文。', 'text_empty');
    const agent = this.getAgent?.();
    if (!agent) throw new ToolsError('Cyan 暂时无法回答，请检查网络或本地组件。', 'agent_unavailable');
    const settings = this._settings();
    try {
      const result = await agent.reply({
        source,
        targetLanguage: settings.targetLanguage || 'zh',
      });
      if (!result?.available || !result.reply) {
        throw new ToolsError('Cyan 暂时无法回答，请检查网络或本地组件。', 'agent_unavailable');
      }
      const parsed = this.parseReplySuggestions(result.reply);
      return { ...parsed, engine: result.engine || 'Cyan' };
    } catch (error) {
      if (error instanceof ToolsError) throw error;
      this.logger?.error?.(`[cyantrans][tools] reply failed: ${error.message}`);
      throw new ToolsError('Cyan 暂时无法回答，请检查网络或本地组件。', 'agent_unavailable');
    }
  }

  async chatText(payload = {}) {
    const question = String(payload?.question || payload || '').trim();
    if (!question) throw new ToolsError('请输入想问 Cyan 的问题。', 'chat_empty');
    if (question.length > 1000) throw new ToolsError('问题过长（最多 1000 字）。', 'text_too_long');
    const agent = this.getAgent?.();
    if (!agent) throw new ToolsError('Cyan 暂时无法回答，请检查网络或本地组件。', 'agent_unavailable');
    const settings = this._settings();
    try {
      const result = await agent.chat({
        question,
        context: payload?.context || {},
        turns: Array.isArray(payload?.turns) ? payload.turns : [],
        targetLanguage: settings.targetLanguage || 'zh',
      });
      if (!result?.available || !result.answer) {
        throw new ToolsError('Cyan 暂时无法回答，请检查网络或本地组件。', 'agent_unavailable');
      }
      return { question, answer: result.answer, engine: result.engine || 'Cyan' };
    } catch (error) {
      if (error instanceof ToolsError) throw error;
      this.logger?.error?.(`[cyantrans][tools] chat failed: ${error.message}`);
      throw new ToolsError('Cyan 暂时无法回答，请检查网络或本地组件。', 'agent_unavailable');
    }
  }

  async _localOcr(buffer) {
    const status = this.ocrStatus();
    if (!status.available) {
      throw new ToolsError(
        'Cyan 识别核心尚未就绪。请重新安装应用或下载识别核心。',
        'ocr_model_missing',
      );
    }
    const worker = await this._ocrWorker();
    const result = await worker.recognize(buffer);
    const text = String(result?.data?.text || '')
      .replace(/\r/g, '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n');
    return { text, engine: 'tesseract.js', confidence: result?.data?.confidence ?? null };
  }

  async _cloudVision(buffer, mime) {
    const settings = this._settings();
    const apiKey = await this.getApiKey?.();
    const base64 = buffer.toString('base64');
    const content = await cloudChat({
      apiKey,
      baseUrl: settings.apiBaseUrl,
      model: settings.textModel || 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content:
            'Extract all visible text from the image. Preserve line breaks. Return only the extracted text.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Extract the text from this image.' },
            { type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } },
          ],
        },
      ],
    });
    return { text: content, engine: `cloud:${settings.engine}` };
  }

  async recognizeImageBuffer(buffer, { mime = 'image/png', fileName = '' } = {}) {
    this.lastImageBuffer = buffer;
    this.lastImageMime = mime;
    this.lastImageName = fileName;
    if (!buffer || !buffer.length) throw new ToolsError('图片为空。', 'image_empty');
    if (buffer.length > MAX_IMAGE_BYTES) {
      throw new ToolsError(
        `图片过大（${(buffer.length / 1024 / 1024).toFixed(1)} MB），请压缩到 5 MB 以内后重试。`,
        'image_too_large',
      );
    }
    const settings = this._settings();
    let extracted;
    // Vision APIs are only attempted when the user explicitly selected a
    // cloud provider. DeepSeek is text-first, so it falls back to local OCR.
    if (settings.engine === 'openai' || settings.engine === 'custom') {
      try {
        extracted = await this._cloudVision(buffer, mime);
      } catch (error) {
        this.logger?.warn?.(`[cyantrans] cloud OCR failed, using local OCR: ${error.message}`);
        extracted = await this._localOcr(buffer);
      }
    } else {
      extracted = await this._localOcr(buffer);
    }
    let translation = '';
    let translationError = '';
    let imageAgent = null;
    try {
      const agentResult = await this._translateWithAgent(
        extracted.text,
        settings.targetLanguage || 'zh',
        settings.localSourceLanguage || 'en',
        'ocr',
      );
      if (agentResult) {
        translation = agentResult.translation;
        imageAgent = { engine: agentResult.engine, degraded: false };
      } else {
        throw new ToolsError(
          'Cyan 智能引擎尚未就绪。请先在设置中下载或导入核心组件。',
          'agent_model_missing',
        );
      }
    } catch (error) {
      translationError = error.message || String(error);
    }
    let summary = '';
    let summaryError = extracted.text ? '' : '未识别到可总结的文字。';
    if (extracted.text && this.getAgent?.()) {
      try {
        const summarized = await this.getAgent().summarize({ text: extracted.text });
        if (summarized?.available && summarized.summary) summary = summarized.summary;
        else summaryError = 'Cyan 暂时无法生成摘要。';
      } catch (error) {
        summaryError = 'Cyan 暂时无法生成摘要。';
        this.logger?.warn?.(`[cyantrans][tools] image summary failed: ${error.message}`);
      }
    }
    const imageResult = {
      source: extracted.text,
      translation,
      translationError,
      summary,
      summaryError,
      ocrEngine: extracted.engine,
      confidence: extracted.confidence ?? null,
      fileName,
      size: buffer.length,
      mime,
      preview: `data:${mime};base64,${buffer.toString('base64')}`,
      ...(imageAgent ? { agent: imageAgent } : {}),
    };
    return imageResult;
  }

  async reRecognizeImage() {
    if (!this.lastImageBuffer) {
      throw new ToolsError('还没有识别过的图片。请先选择或粘贴一张图片。', 'image_missing');
    }
    return this.recognizeImageBuffer(this.lastImageBuffer, {
      mime: this.lastImageMime || 'image/png',
      fileName: this.lastImageName || '图片',
    });
  }

  async recognizeImageFile(filePath) {
    const resolved = path.resolve(String(filePath || ''));
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) throw new ToolsError('请选择图片文件。', 'image_not_file');
    const buffer = fs.readFileSync(resolved);
    return this.recognizeImageBuffer(buffer, {
      mime: mimeForPath(resolved),
      fileName: path.basename(resolved),
    });
  }

  async recognizeClipboardImage() {
    const { clipboard } = require('electron');
    // Electron 45 replaced the legacy readImage() helper with the async
    // ClipboardItem API. Support both so the tool is forward compatible.
    if (typeof clipboard.readImage === 'function') {
      const image = clipboard.readImage();
      if (image && !image.isEmpty()) {
        return this.recognizeImageBuffer(image.toPNG(), {
          mime: 'image/png',
          fileName: '剪贴板图片',
        });
      }
    }
    const items = typeof clipboard.read === 'function' ? await clipboard.read() : [];
    for (const item of items) {
      const imageType = (item.types || []).find((type) => /^image\//iu.test(type));
      if (!imageType) continue;
      const blob = await item.getType(imageType);
      if (!blob || typeof blob.arrayBuffer !== 'function') continue;
      const buffer = Buffer.from(await blob.arrayBuffer());
      if (!buffer.length) continue;
      const mime = imageType.split(';')[0].trim();
      return this.recognizeImageBuffer(buffer, { mime, fileName: '剪贴板图片' });
    }
    throw new ToolsError('剪贴板中没有图片。先复制一张截图或图片，再按 Ctrl+V。', 'clipboard_empty');
  }
}

module.exports = { ToolsService, ToolsError, MAX_IMAGE_BYTES, MAX_TEXT_CHARS };
