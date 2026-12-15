'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const AGENT_MODELS = Object.freeze([
  {
    id: 'qwen2.5-1.5b-instruct',
    label: 'Cyan 智能引擎 · 深度版',
    file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    minBytes: 1000 * 1024 * 1024,
    expectedBytes: 1117320736,
  },
]);

const MIN_FREE_MEMORY_BYTES = 900 * 1024 * 1024;
const MAX_CONTEXT_TURNS = 3;
const SLOW_LOAD_MS = 10000;
const IDLE_RELEASE_MS = 5 * 60 * 1000;
const LANGUAGE_NAMES = {
  zh: '简体中文',
  zt: '繁体中文',
  'zh-TW': '繁体中文',
  en: '英语',
  ja: '日本语',
  ko: '韩语',
  fr: '法语',
  de: '德语',
  es: '西班牙语',
  ru: '俄语',
  pt: '葡萄牙语',
  it: '意大利语',
  ar: '阿拉伯语',
  th: '泰语',
  vi: '越南语',
  id: '印度尼西亚语',
  tr: '土耳其语',
  nl: '荷兰语',
  pl: '波兰语',
  hi: '印地语',
  la: '拉丁语',
};

const SYSTEM_PROMPT = [
  '你是“青译 (CyanTrans)”软件内置的专属智能体，你的名字叫 Cyan。',
  '你精通多国语言，任务是将用户的输入直接翻译为【{目标语言}】，并结合语境进行润色。',
  '只输出译文，不要任何解释。',
].join('');

const STYLE_PROMPTS = Object.freeze({
  literal: '请采用严谨直译，优先保持术语准确、句子结构和原文信息，不要过度意译。',
  natural: '请使用地道、自然的口语化表达，符合目标语言的日常说法。',
  anime: '请使用二次元风格或网络流行语进行翻译，保持幽默感，但不要改变原意。',
});

function glossaryInstruction(value) {
  if (!Array.isArray(value) || !value.length) return '';
  const rules = value
    .slice(0, 60)
    .map((item) => ({
      source: String(item?.source || '').trim().slice(0, 80),
      target: String(item?.target || '').trim().slice(0, 80),
    }))
    .filter((item) => item.source && item.target)
    .map((item) => `${item.source} -> ${item.target}`);
  if (!rules.length) return '';
  return ` 在翻译时，如果遇到以下词汇，必须替换为指定译文：[${rules.join('；')}]。`;
}

function normalizeTranslationStyle(value) {
  return Object.prototype.hasOwnProperty.call(STYLE_PROMPTS, value) ? value : 'natural';
}

function normalizeModelName() {
  return process.env.FUYI_AGENT_MODEL || '';
}

function heuristicCleanSource(text, kind) {
  let value = String(text || '').trim();
  if (!value) return '';
  if (kind === 'asr' || kind === 'ocr') {
    const filler = '(?:呃|嗯|额|啊|那个|就是说|然后呢|怎么说呢)';
    let previous = '';
    while (previous !== value) {
      previous = value;
      value = value
        .replace(new RegExp(`^${filler}[，,、\\s]*`, 'u'), '')
        .replace(new RegExp(`([，,。！？!?])\\s*${filler}[，,、\\s]*`, 'gu'), '$1');
    }
    value = value
      .replace(new RegExp(filler, 'gu'), '')
      .replace(/^[，,。！？!?\s]+/u, '')
      .replace(/\s+/gu, ' ')
      .replace(/\s+([，。！？!?；;：:])/gu, '$1')
      .replace(/([，。！？!?；;：:])\1+/gu, '$1')
      .trim();
  }
  return value;
}

function heuristicPolish(translation) {
  let value = String(translation || '').trim();
  if (!value) return '';
  value = value
    .replace(/\s+([，。！？!?；;：:])/gu, '$1')
    .replace(/([，。！？!?；;：:])\s+/gu, '$1')
    .replace(/([，。！？!?；;：:])\1+/gu, '$1')
    .replace(/\s{2,}/gu, ' ')
    .trim();
  if (value && !/[。！？!?]$/u.test(value)) value += '。';
  return value;
}

function cleanModelAnswer(answer) {
  let value = String(answer || '').trim();
  value = value.replace(/^```(?:json|text)?/iu, '').replace(/```$/u, '').trim();
  const json = value.match(/\{[\s\S]*\}/u);
  if (json) {
    try {
      const parsed = JSON.parse(json[0]);
      if (parsed && typeof parsed === 'object') {
        const candidate = parsed.translation || parsed.text || parsed.result;
        if (typeof candidate === 'string' && candidate.trim()) value = candidate.trim();
      }
    } catch {
      // Fall through to plain text.
    }
  }
  value = value.replace(/^["“「『]|["”」』]$/gu, '').trim();
  value = value.replace(/^(?:好的|当然|没问题|可以)[，,、]\s*/u, '').trim();
  value = value
    .replace(/^(?:最终译文|翻译结果|译文|翻译|日文|日本語訳|翻訳|Japanese translation)\s*[：:]\s*/iu, '')
    .trim();
  return value;
}

function comparableText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

/**
 * LocalAgentTranslator wraps node-llama-cpp and provides the
 * "correct → translate → polish" pipeline behind one final translation.
 *
 * Model: Qwen2.5-1.5B-Instruct (Apache 2.0), loaded from user data.
 * cleanup/Qwen fallback. Models are loaded in the background, never in the
 * renderer.
 */
class LocalAgentTranslator extends EventEmitter {
  constructor({ dataDir, getSettings, logger = console, modelPath, fallbackModels = [], onUsage } = {}) {
    super();
    this.dataDir = dataDir;
    this.getSettings = typeof getSettings === 'function' ? getSettings : () => ({});
    this.logger = logger;
    this.onUsage = typeof onUsage === 'function' ? onUsage : null;
    this.modelCandidates = AGENT_MODELS.map((model) => ({
      ...model,
      path: path.join(dataDir || '', 'models', 'agent', model.file),
    }));
    if (modelPath || normalizeModelName()) {
      const selected = modelPath || normalizeModelName();
      const seen = new Set([path.resolve(selected)]);
      const fallbacks = [];
      for (const entry of fallbackModels) {
        const candidatePath = typeof entry === 'string' ? entry : entry?.path;
        if (!candidatePath) continue;
        const resolved = path.resolve(candidatePath);
        if (seen.has(resolved)) continue;
        seen.add(resolved);
        fallbacks.push({
          id: `fallback-${fallbacks.length + 1}`,
          label: (typeof entry === 'object' && entry.label) || path.basename(candidatePath),
          file: path.basename(candidatePath),
          path: candidatePath,
          minBytes: 400 * 1024 * 1024,
          expectedBytes: null,
          fallback: true,
        });
      }
      this.modelCandidates = [
        {
          id: 'selected',
          label: path.basename(selected),
          file: path.basename(selected),
          path: selected,
          minBytes: 400 * 1024 * 1024,
          expectedBytes: null,
          fallback: false,
        },
        ...fallbacks,
      ];
      this.primaryModelPath = selected;
    }
    this.model = null;
    this.llama = null;
    this.loading = null;
    this.queue = Promise.resolve();
    this.recent = [];
    this.busyCount = 0;
    this.lastActiveAt = 0;
    this.idleTimer = null;
    this.memoryEstimateMB = 0;
    this.status = {
      state: 'idle',
      engine: 'fallback',
      detail: 'Cyan 智能引擎待命',
      modelPath: this.primaryModelPath || '',
      modelLabel: null,
      primaryModelPath: this.primaryModelPath || '',
      fallbackUsed: false,
      fallbackModelPath: null,
    };
  }

  getStatus() {
    return {
      ...this.status,
      loaded: Boolean(this.model),
      memoryEstimateMB: this.memoryEstimateMB,
      idleReleaseMs: IDLE_RELEASE_MS,
    };
  }

  _setStatus(state, detail, extra = {}) {
    this.status = { ...this.status, state, detail, ...extra };
    this.emit('status', this.getStatus());
  }

  async setEnabled(enabled) {
    if (!enabled) {
      this._setStatus('idle', 'Cyan 已关闭', { engine: 'off' });
      void this.release();
      return false;
    }
    return this.warm();
  }

  _touch() {
    this.lastActiveAt = Date.now();
    if (this.model || this.loading) this._scheduleIdleRelease();
  }

  _scheduleIdleRelease() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      void this.release();
    }, IDLE_RELEASE_MS);
    this.idleTimer.unref?.();
  }

  /** Unload the LLM and free its memory; the next request reloads on demand. */
  async release() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.busyCount > 0 || this.loading) return false;
    const hadModel = Boolean(this.model);
    try {
      await this.model?.dispose?.();
    } catch {
      // Model may already be released.
    }
    this.model = null;
    this.modelId = null;
    this.memoryEstimateMB = 0;
    try {
      await this.llama?.dispose?.();
    } catch {
      // Runtime may already be released.
    }
    this.llama = null;
    if (hadModel) {
      this._setStatus('idle', 'Cyan 智能引擎已释放内存，翻译时自动重新加载', {
        engine: 'off',
        slow: false,
      });
    }
    return hadModel;
  }

  _findCandidate() {
    for (const candidate of this.modelCandidates) {
      try {
        const stat = fs.statSync(candidate.path);
        if (stat.size >= candidate.minBytes) return { ...candidate, size: stat.size };
      } catch {
        // Try the next model.
      }
    }
    return null;
  }

  async warm() {
    if (this.model) {
      this._setStatus('ready', `${this.status.modelLabel || 'Cyan 智能引擎'} 已就绪`, {
        engine: this.status.engine === 'off' ? 'qwen2.5' : this.status.engine,
        slow: false,
      });
      return true;
    }
    if (this.loading) return this.loading;
    if (os.freemem() < MIN_FREE_MEMORY_BYTES) {
      this._setStatus('degraded', 'Cyan 暂时无法回答，请检查网络或本地组件', {
        engine: 'fallback',
        reason: 'insufficient_memory',
      });
      return false;
    }
    const candidate = this._findCandidate();
    if (!candidate) {
      const first = this.modelCandidates[0];
      this.logger?.error?.(
        `[cyantrans agent] no usable model file; candidates=${this.modelCandidates
          .map((entry) => entry.path)
          .join(' | ')}`,
      );
      this._setStatus('degraded', 'Cyan 暂时无法回答，请检查网络或本地组件', {
        engine: 'fallback',
        reason: 'model_missing',
        modelPath: first?.path || '',
      });
      return false;
    }

    this._setStatus('loading', `正在加载 ${candidate.label}…`, {
      engine: 'local-llm',
      modelPath: candidate.path,
      modelLabel: candidate.label,
      slow: false,
    });
    let slowTimer = setTimeout(() => {
      if (!this.model) {
        this._setStatus('loading', 'Cyan 正在准备，可先使用普通翻译', {
          engine: 'local-llm',
          modelPath: candidate.path,
          modelLabel: candidate.label,
          slow: true,
        });
      }
    }, SLOW_LOAD_MS);
    slowTimer.unref?.();

    this.loading = (async () => {
      try {
        const module = await import('node-llama-cpp');
        this.llama = await module.getLlama({ gpu: false });
        const attempts = [
          candidate,
          ...this.modelCandidates.filter((entry) => entry.path !== candidate.path),
        ];
        let lastError = null;
        for (const entry of attempts) {
          try {
            const stat = fs.statSync(entry.path);
            if (stat.size < entry.minBytes) continue;
            this.model = await this.llama.loadModel({ modelPath: entry.path });
            this.modelId = entry.id;
            this.memoryEstimateMB = Math.max(300, Math.ceil((stat.size / 1048576) * 1.3) + 240);
            this._scheduleIdleRelease();
            const fallbackUsed = Boolean(entry.fallback);
            this._setStatus(
              'ready',
              fallbackUsed ? `${entry.label} 备用已就绪` : `${entry.label} 已就绪`,
              {
                engine: 'qwen2.5',
                modelPath: entry.path,
                modelLabel: entry.label,
                primaryModelPath: this.primaryModelPath || '',
                fallbackUsed,
                fallbackModelPath: fallbackUsed ? entry.path : null,
                slow: false,
              },
            );
            return true;
          } catch (error) {
            lastError = error;
            this.model = null;
            this.logger?.warn?.(`[cyantrans agent] ${entry.label} load failed: ${error.message}`);
          }
        }
        this.logger?.error?.(
          `[cyantrans agent] all models failed: ${lastError?.message || 'unknown'}`,
          lastError?.stack || lastError,
        );
        this._setStatus('degraded', 'Cyan 暂时无法回答，请检查网络或本地组件', {
          engine: 'fallback',
          reason: 'load_failed',
        });
        return false;
      } catch (error) {
        this.logger?.warn?.(`[cyantrans agent] runtime load failed: ${error.message}`);
        this.model = null;
        this.llama = null;
        this._setStatus('degraded', 'Cyan 暂时无法回答，请检查网络或本地组件', {
          engine: 'fallback',
          reason: 'runtime_missing',
        });
        return false;
      } finally {
        clearTimeout(slowTimer);
        slowTimer = null;
        this.loading = null;
      }
    })();
    return this.loading;
  }

  async translate({ source, targetLanguage = 'zh', sourceLanguage = 'auto', kind = 'text', onTextChunk, style: styleOverride } = {}) {
    const text = String(source || '').trim();
    if (!text) return { translation: '', engine: 'empty', available: false };
    this._touch();
    this.busyCount += 1;
    if (this.loading) await this.loading.catch(() => {});
    if (!this.model) {
      await this.warm().catch(() => {});
    }
    if (!this.model) {
      this.busyCount = Math.max(0, this.busyCount - 1);
      return {
        translation: '',
        engine: 'fallback',
        available: false,
        reason: this.status.reason,
        fallbackUsed: false,
      };
    }

    const task = this.queue.then(async () => {
      const { LlamaChatSession } = await import('node-llama-cpp');
      const context = await this.model.createContext({ contextSize: 3072 });
      const targetCode = targetLanguage || 'zh';
      const targetName = LANGUAGE_NAMES[targetCode] || targetCode;
      const currentSettings = this.getSettings?.() || {};
      const style = normalizeTranslationStyle(styleOverride || currentSettings.translationStyle);
      const systemPrompt =
        `${SYSTEM_PROMPT.replace('{目标语言}', targetName)} ${STYLE_PROMPTS[style]}` +
        glossaryInstruction(currentSettings.glossary);
      const session = new LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt,
      });
      const prompt =
        `请将以下文本翻译为${targetName}，只输出翻译结果，不要任何解释。` +
        (kind === 'ocr'
          ? '请过滤掉图片中的 UI 按钮文字、页码、水印等无效信息，并尝试还原原文的段落排版结构。'
          : '') +
        `文本：${text}`;
      let streamBuffer = '';
      const emitChunk = typeof onTextChunk === 'function'
        ? (chunk, meta = {}) => {
            streamBuffer += chunk;
            onTextChunk(cleanModelAnswer(streamBuffer), { reset: Boolean(meta.reset) });
          }
        : null;
      this._setStatus('thinking', 'Cyan 正在思考…', {
        engine: this.status.engine,
        modelPath: this.status.modelPath,
        modelLabel: this.status.modelLabel,
      });
      try {
        let answer = await session.prompt(prompt, {
          maxTokens: 220,
          temperature: 0.15,
          topP: 0.9,
          onTextChunk: emitChunk || undefined,
        });
        let translation = cleanModelAnswer(answer);
        if (translation && comparableText(translation) === comparableText(text)) {
          // Small models sometimes echo the source. Retry once with an explicit
          // instruction before declaring the target language unsupported.
          const retryPrompt =
            `请将以下文本翻译为${targetName}，只输出翻译结果，不要任何解释，` +
            `也不要复制原文。文本：${text}`;
          if (emitChunk) {
            streamBuffer = '';
            emitChunk('', { reset: true });
          }
          answer = await session.prompt(retryPrompt, {
            maxTokens: 220,
            temperature: 0.1,
            topP: 0.85,
            onTextChunk: emitChunk || undefined,
          });
          translation = cleanModelAnswer(answer);
        }
        if (!translation) throw new Error('empty model output');
        if (comparableText(translation) === comparableText(text)) {
          const error = new Error(
            `Cyan 未能把文本翻译为${targetName}，输出仍与原文相同。`,
          );
          error.code = 'untranslated_output';
          error.details = {
            targetLanguage: targetCode,
            targetName,
            sourceLanguage,
          };
          throw error;
        }
        this.recent.push({ source: text, translation });
        if (this.recent.length > MAX_CONTEXT_TURNS) this.recent.shift();
        try {
          this.onUsage?.({ chars: text.length, requests: 1, targetLanguage: targetCode });
        } catch {
          // Stats must never break a translation.
        }
        return {
          translation,
          engine: this.status.engine,
          available: true,
          fallbackUsed: Boolean(this.status.fallbackUsed),
          modelLabel: this.status.modelLabel,
          targetLanguage: targetCode,
        };
      } finally {
        try {
          await context.dispose?.();
        } catch {
          // Best-effort cleanup.
        }
        this.busyCount = Math.max(0, this.busyCount - 1);
        this._touch();
        if (this.model) {
          this._setStatus('ready', `${this.status.modelLabel || 'Cyan 智能引擎'} 已就绪`, {
            engine: this.status.engine,
            slow: false,
          });
        }
      }
    });
    this.queue = task.catch(() => {});
    return task;
  }

  async explain({ source, targetLanguage = 'zh', sourceLanguage = 'auto' } = {}) {
    const text = String(source || '').trim();
    if (!text) return { explanation: '', available: false, engine: 'empty' };
    this._touch();
    this.busyCount += 1;
    if (this.loading) await this.loading.catch(() => {});
    if (!this.model) await this.warm().catch(() => {});
    if (!this.model) {
      this.busyCount = Math.max(0, this.busyCount - 1);
      return {
        explanation: '',
        available: false,
        engine: 'fallback',
        reason: this.status.reason,
      };
    }

    const task = this.queue.then(async () => {
      const { LlamaChatSession } = await import('node-llama-cpp');
      const context = await this.model.createContext({ contextSize: 3072 });
      const targetName = LANGUAGE_NAMES[targetLanguage || 'zh'] || targetLanguage || '中文';
      const systemPrompt =
        '你是“青译 (CyanTrans)”软件内置的专属智能体，你的名字叫 Cyan。' +
        '你擅长解释文本中的含义、梗、语法和上下文。只输出简洁解释，不要寒暄。';
      const session = new LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt,
      });
      const prompt =
        `请结合语境，用不超过50字解释这段文本的深层含义、梗或语法点：【${text}】`;
      this._setStatus('thinking', 'Cyan 正在思考…', {
        engine: this.status.engine,
        modelPath: this.status.modelPath,
        modelLabel: this.status.modelLabel,
      });
      try {
        const answer = await session.prompt(prompt, {
          maxTokens: 140,
          temperature: 0.2,
          topP: 0.9,
        });
        const explanation = Array.from(cleanModelAnswer(answer)).slice(0, 50).join('');
        if (!explanation) throw new Error('empty explanation');
        return {
          explanation,
          available: true,
          engine: this.status.engine,
          modelLabel: this.status.modelLabel,
        };
      } finally {
        try {
          await context.dispose?.();
        } catch {
          // Best-effort cleanup.
        }
        this.busyCount = Math.max(0, this.busyCount - 1);
        this._touch();
        if (this.model) {
          this._setStatus('ready', `${this.status.modelLabel || 'Cyan 智能引擎'} 已就绪`, {
            engine: this.status.engine,
            slow: false,
          });
        }
      }
    });
    this.queue = task.catch(() => {});
    return task;
  }

  async summarize({ text } = {}) {
    const source = String(text || '').trim();
    if (!source) return { summary: '', available: false, engine: 'empty' };
    this._touch();
    this.busyCount += 1;
    if (this.loading) await this.loading.catch(() => {});
    if (!this.model) await this.warm().catch(() => {});
    if (!this.model) {
      this.busyCount = Math.max(0, this.busyCount - 1);
      return { summary: '', available: false, engine: 'fallback', reason: this.status.reason };
    }
    const task = this.queue.then(async () => {
      const { LlamaChatSession } = await import('node-llama-cpp');
      const context = await this.model.createContext({ contextSize: 3072 });
      const session = new LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt:
          '你是“青译 (CyanTrans)”软件内置的专属智能体，你的名字叫 Cyan。' +
          '你擅长从截图或图片文字中提炼内容、判断用途和总结关键信息。只输出摘要，不要寒暄。',
      });
      const prompt =
        `请根据以下从图片中提取的文字，用不超过80字总结图片内容、用途和关键信息：\n${source}`;
      this._setStatus('thinking', 'Cyan 正在思考…', {
        engine: this.status.engine,
        modelPath: this.status.modelPath,
        modelLabel: this.status.modelLabel,
      });
      try {
        const answer = await session.prompt(prompt, {
          maxTokens: 180,
          temperature: 0.2,
          topP: 0.9,
        });
        const summary = Array.from(cleanModelAnswer(answer)).slice(0, 100).join('');
        if (!summary) throw new Error('empty summary');
        return {
          summary,
          available: true,
          engine: this.status.engine,
          modelLabel: this.status.modelLabel,
        };
      } finally {
        try {
          await context.dispose?.();
        } catch {
          // Best-effort cleanup.
        }
        this.busyCount = Math.max(0, this.busyCount - 1);
        this._touch();
        if (this.model) {
          this._setStatus('ready', `${this.status.modelLabel || 'Cyan 智能引擎'} 已就绪`, {
            engine: this.status.engine,
            slow: false,
          });
        }
      }
    });
    this.queue = task.catch(() => {});
    return task;
  }

  async chat({ question, context = {}, turns = [], targetLanguage = 'zh' } = {}) {
    const text = String(question || '').trim();
    if (!text) return { answer: '', available: false, engine: 'empty' };
    this._touch();
    this.busyCount += 1;
    if (this.loading) await this.loading.catch(() => {});
    if (!this.model) await this.warm().catch(() => {});
    if (!this.model) {
      this.busyCount = Math.max(0, this.busyCount - 1);
      return { answer: '', available: false, engine: 'fallback', reason: this.status.reason };
    }
    const task = this.queue.then(async () => {
      const { LlamaChatSession } = await import('node-llama-cpp');
      const context = await this.model.createContext({ contextSize: 2048 });
      const targetName = LANGUAGE_NAMES[targetLanguage || 'zh'] || targetLanguage || '中文';
      const session = new LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt:
          '你是“青译 (CyanTrans)”软件内置的专属智能体，你的名字叫 Cyan。' +
          '你在帮助用户理解刚才翻译的文本。结合上下文直接回答问题，不要寒暄。',
      });
      const lines = ['以下是刚才的翻译上下文：'];
      if (context?.source || context?.translation) {
        lines.push(`原文：${context.source || ''}`);
        lines.push(`译文：${context.translation || ''}`);
      }
      const recentTurns = Array.isArray(turns) ? turns.slice(-6) : [];
      for (const turn of recentTurns) {
        lines.push(`用户追问：${turn.question || ''}`);
        lines.push(`Cyan 回答：${turn.answer || ''}`);
      }
      lines.push(`用户的新问题：${text}`);
      lines.push('请直接回答，不要寒暄，不超过120字。');
      const prompt = lines.join('\n');
      this._setStatus('thinking', 'Cyan 正在思考…', {
        engine: this.status.engine,
        modelPath: this.status.modelPath,
        modelLabel: this.status.modelLabel,
      });
      try {
        const answer = await session.prompt(prompt, {
          maxTokens: 220,
          temperature: 0.3,
          topP: 0.9,
        });
        const cleaned = Array.from(cleanModelAnswer(answer)).slice(0, 240).join('');
        if (!cleaned) throw new Error('empty chat answer');
        return {
          answer: cleaned,
          available: true,
          engine: this.status.engine,
          modelLabel: this.status.modelLabel,
        };
      } finally {
        try {
          await context.dispose?.();
        } catch {
          // Best-effort cleanup.
        }
        this.busyCount = Math.max(0, this.busyCount - 1);
        this._touch();
        if (this.model) {
          this._setStatus('ready', `${this.status.modelLabel || 'Cyan 智能引擎'} 已就绪`, {
            engine: this.status.engine,
            slow: false,
          });
        }
      }
    });
    this.queue = task.catch(() => {});
    return task;
  }

  async reply({ source, targetLanguage = 'zh' } = {}) {
    const text = String(source || '').trim();
    if (!text) return { reply: '', available: false, engine: 'empty' };
    this._touch();
    this.busyCount += 1;
    if (this.loading) await this.loading.catch(() => {});
    if (!this.model) await this.warm().catch(() => {});
    if (!this.model) {
      this.busyCount = Math.max(0, this.busyCount - 1);
      return { reply: '', available: false, engine: 'fallback', reason: this.status.reason };
    }
    const task = this.queue.then(async () => {
      const { LlamaChatSession } = await import('node-llama-cpp');
      const context = await this.model.createContext({ contextSize: 3072 });
      const targetName = LANGUAGE_NAMES[targetLanguage || 'zh'] || targetLanguage || '中文';
      const session = new LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt:
          '你是“青译 (CyanTrans)”软件内置的专属智能体，你的名字叫 Cyan。' +
          '你擅长替用户起草高情商的回复，并分析对方语气。',
      });
      const prompt =
        '用户收到了一段外文消息。请结合语境分析对方的态度（如：友好、生气、正式），' +
        '并给出 3 条中文回复建议，以及对应的外文翻译。\n\n外文消息：' +
        text +
        `\n\n请严格按以下格式输出（目标语言 ${targetName}）：\n态度：…\n1. 中文：…\n外文：…\n2. 中文：…\n外文：…\n3. 中文：…\n外文：…`;
      this._setStatus('thinking', 'Cyan 正在思考…', {
        engine: this.status.engine,
        modelPath: this.status.modelPath,
        modelLabel: this.status.modelLabel,
      });
      try {
        const answer = await session.prompt(prompt, {
          maxTokens: 420,
          temperature: 0.35,
          topP: 0.92,
        });
        const reply = Array.from(cleanModelAnswer(answer)).slice(0, 1600).join('');
        if (!reply) throw new Error('empty reply');
        return {
          reply,
          available: true,
          engine: this.status.engine,
          modelLabel: this.status.modelLabel,
        };
      } finally {
        try {
          await context.dispose?.();
        } catch {
          // Best-effort cleanup.
        }
        this.busyCount = Math.max(0, this.busyCount - 1);
        this._touch();
        if (this.model) {
          this._setStatus('ready', `${this.status.modelLabel || 'Cyan 智能引擎'} 已就绪`, {
            engine: this.status.engine,
            slow: false,
          });
        }
      }
    });
    this.queue = task.catch(() => {});
    return task;
  }

  async report({ historyText } = {}) {
    const history = String(historyText || '').trim();
    if (!history) return { report: '', available: false, engine: 'empty' };
    this._touch();
    this.busyCount += 1;
    if (this.loading) await this.loading.catch(() => {});
    if (!this.model) await this.warm().catch(() => {});
    if (!this.model) {
      this.busyCount = Math.max(0, this.busyCount - 1);
      return { report: '', available: false, engine: 'fallback', reason: this.status.reason };
    }
    const task = this.queue.then(async () => {
      const { LlamaChatSession } = await import('node-llama-cpp');
      const context = await this.model.createContext({ contextSize: 3072 });
      const session = new LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt:
          '你是“青译 (CyanTrans)”软件内置的专属智能体，你的名字叫 Cyan。' +
          '你是一位专业的外语私教，善于从翻译历史中总结学习重点。',
      });
      const prompt =
        '你是一个专业的外语私教。请根据用户的翻译历史，总结出他最近关心的领域，' +
        '并提取出 5 个高频/核心生词，并附上用法解释。最后给出学习建议。\n\n翻译历史：\n' + history;
      this._setStatus('thinking', 'Cyan 正在思考…', {
        engine: this.status.engine,
        modelPath: this.status.modelPath,
        modelLabel: this.status.modelLabel,
      });
      try {
        const answer = await session.prompt(prompt, {
          maxTokens: 480,
          temperature: 0.3,
          topP: 0.9,
        });
        const report = Array.from(cleanModelAnswer(answer)).slice(0, 2000).join('');
        if (!report) throw new Error('empty report');
        return {
          report,
          available: true,
          engine: this.status.engine,
          modelLabel: this.status.modelLabel,
        };
      } finally {
        try {
          await context.dispose?.();
        } catch {
          // Best-effort cleanup.
        }
        this.busyCount = Math.max(0, this.busyCount - 1);
        this._touch();
        if (this.model) {
          this._setStatus('ready', `${this.status.modelLabel || 'Cyan 智能引擎'} 已就绪`, {
            engine: this.status.engine,
            slow: false,
          });
        }
      }
    });
    this.queue = task.catch(() => {});
    return task;
  }

  async enhance({ source, translation, kind = 'text', targetLanguage = 'zh', sourceLanguage = 'auto' } = {}) {
    const cleaned = heuristicCleanSource(source, kind);
    const result = await this.translate({
      source: cleaned || source,
      targetLanguage,
      sourceLanguage,
      kind,
    });
    if (result.available && result.translation) {
      return {
        source: cleaned || source,
        translation: result.translation,
        engine: result.engine,
        degraded: false,
      };
    }
    return {
      source: cleaned || source,
      translation: heuristicPolish(translation),
      engine: 'fallback',
      degraded: true,
    };
  }
}

// Backwards-compatible names used by the rest of the main process.
const AgentService = LocalAgentTranslator;

module.exports = {
  LocalAgentTranslator,
  AgentService,
  SYSTEM_PROMPT,
  AGENT_MODELS,
  heuristicCleanSource,
  heuristicPolish,
  cleanModelAnswer,
};
