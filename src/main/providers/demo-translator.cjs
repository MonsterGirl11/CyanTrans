'use strict';

const { SpeechTranslator } = require('./speech-translator.cjs');

const DEMO_SCRIPTS = {
  zh: [
    {
      source: 'Welcome back to the live session. Today we are exploring how real-time translation connects people across languages.',
      translation: '欢迎回到直播现场。今天我们一起来探索实时翻译如何跨越语言，把人连接在一起。',
    },
    {
      source: 'The model listens continuously, so the subtitles keep pace with the speaker instead of waiting for a full sentence.',
      translation: '模型会持续聆听，因此字幕能紧跟说话者的节奏，而不必等到整句话结束。',
    },
    {
      source: 'You can switch between your microphone and system audio at any time from the control panel.',
      translation: '你可以随时在控制面板中切换麦克风与系统声音，字幕会无缝继续。',
    },
    {
      source: 'Transparency and click-through are optional. Hover over the top bar whenever you need to drag the overlay.',
      translation: '透明背景和点击穿透都是可选项。需要拖动悬浮窗时，只需将鼠标移到顶部栏。',
    },
  ],
  en: [
    {
      source: '欢迎回到直播现场。今天我们一起来探索实时翻译如何跨越语言，把人连接在一起。',
      translation: 'Welcome back to the live session. Today we are exploring how real-time translation connects people across languages.',
    },
    {
      source: '模型会持续聆听，因此字幕能紧跟说话者的节奏，而不必等到整句话结束。',
      translation: 'The model listens continuously, so the subtitles keep pace with the speaker instead of waiting for a full sentence.',
    },
    {
      source: '你可以随时在控制面板中切换麦克风与系统声音，字幕会无缝继续。',
      translation: 'You can switch between your microphone and system audio at any time from the control panel.',
    },
  ],
  ja: [
    {
      source: 'Welcome back to the live session. Today we are exploring real-time translation.',
      translation: 'ライブセッションへようこそ。今日はリアルタイム翻訳が言葉の壁を越える仕組みを探ります。',
    },
    {
      source: 'The subtitles keep pace with the speaker in real time.',
      translation: '字幕は話し手のペースに合わせてリアルタイムで表示されます。',
    },
  ],
  ko: [
    {
      source: 'Welcome back to the live session.',
      translation: '라이브 세션에 다시 오신 것을 환영합니다.',
    },
    {
      source: 'Real-time translation brings every voice across the language barrier.',
      translation: '실시간 번역은 모든 목소리가 언어의 장벽을 넘도록 도와줍니다.',
    },
  ],
  es: [
    {
      source: 'Welcome back to the live session. Real-time translation brings every voice across the language barrier.',
      translation: 'Bienvenidos de nuevo a la sesión en directo. La traducción en tiempo real conecta todas las voces.',
    },
    {
      source: 'The subtitles follow the speaker without waiting for the whole sentence.',
      translation: 'Los subtítulos siguen al hablante sin esperar a que termine la frase.',
    },
  ],
  fr: [
    {
      source: 'Welcome back to the live session. Real-time translation brings every voice across the language barrier.',
      translation: "Bienvenue dans la session en direct. La traduction en temps réel relie toutes les voix.",
    },
    {
      source: 'The subtitles follow the speaker without waiting for the whole sentence.',
      translation: "Les sous-titres suivent l'orateur sans attendre la fin de la phrase.",
    },
  ],
  de: [
    {
      source: 'Welcome back to the live session. Real-time translation brings every voice across the language barrier.',
      translation: 'Willkommen zurück in der Live-Sitzung. Echtzeit-Übersetzung verbindet jede Stimme über Sprachgrenzen hinweg.',
    },
  ],
};

class DemoTranslator extends SpeechTranslator {
  constructor({ targetLanguage = 'zh', includeSource = true } = {}) {
    super();
    this.targetLanguage = targetLanguage;
    this.includeSource = includeSource;
    this.active = false;
    this.phraseIndex = 0;
    this.timers = new Set();
  }

  get engineName() {
    return 'demo';
  }

  async start() {
    if (this.active) return;
    this.active = true;
    this.emit('status', {
      state: 'ready',
      detail: '演示模式：播放内置双语样例，未调用外部 API',
    });
    this._schedule(() => this._playNextPhrase(), 650);
  }

  _phrases() {
    return DEMO_SCRIPTS[this.targetLanguage] || DEMO_SCRIPTS.en;
  }

  _playNextPhrase() {
    if (!this.active) return;
    const phrases = this._phrases();
    const phrase = phrases[this.phraseIndex % phrases.length];
    this.phraseIndex += 1;

    const translationChunks = tokenize(phrase.translation, this.targetLanguage);
    const sourceChunks = tokenize(phrase.source, 'en');
    let sourceIndex = 0;
    let translationIndex = 0;

    const step = () => {
      if (!this.active) return;
      let progressed = false;
      if (this.includeSource && sourceIndex < sourceChunks.length) {
        this.emit('sourceDelta', sourceChunks[sourceIndex]);
        sourceIndex += 1;
        progressed = true;
      }
      if (translationIndex < translationChunks.length) {
        this.emit('translationDelta', translationChunks[translationIndex]);
        translationIndex += 1;
        progressed = true;
      }

      if (sourceIndex >= sourceChunks.length && translationIndex >= translationChunks.length) {
        this._schedule(() => this._playNextPhrase(), 1750);
      } else if (progressed) {
        this._schedule(step, 88);
      }
    };

    this._schedule(step, 0);
  }

  pushAudio() {
    // Demo output is intentionally independent of the incoming audio samples.
  }

  setIncludeSource(includeSource) {
    this.includeSource = Boolean(includeSource);
  }

  updateTargetLanguage(language) {
    this.targetLanguage = language;
    this.phraseIndex = 0;
  }

  _schedule(callback, delay) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (this.active) callback();
    }, delay);
    this.timers.add(timer);
    return timer;
  }

  async stop() {
    this.active = false;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.emit('status', { state: 'closed', detail: '演示已停止' });
  }
}

function tokenize(text, language) {
  if (language === 'zh' || language === 'ja' || language === 'ko') {
    const chunks = [];
    for (let index = 0; index < text.length; index += 3) {
      chunks.push(text.slice(index, index + 3));
    }
    return chunks;
  }

  // Keep the trailing whitespace attached to words so concatenation is lossless.
  return text.match(/\S+\s*/gu) || [text];
}

module.exports = { DemoTranslator, DEMO_SCRIPTS };

