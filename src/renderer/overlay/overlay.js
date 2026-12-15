'use strict';

const el = {
  root: document.querySelector('#overlay-root'),
  backdrop: document.querySelector('#backdrop'),
  menuDisk: document.querySelector('#menu-disk'),
  menuClose: document.querySelector('#menu-close'),
  primaryScreen: document.querySelector('#primary-screen'),
  speechScreen: document.querySelector('#speech-screen'),
  orb: document.querySelector('#orb'),
  radialAnchor: document.querySelector('.radial-anchor'),
  orbTooltip: document.querySelector('.orb-tooltip'),
  menuItems: [...document.querySelectorAll('[data-action]')],
  speechChoices: [...document.querySelectorAll('[data-source]')],
  speechBack: document.querySelector('#speech-back'),
  panel: document.querySelector('#subtitle-panel'),
  panelTop: document.querySelector('.panel-top'),
  panelStateLabel: document.querySelector('#panel-state-label'),
  panelSourceBadge: document.querySelector('#panel-source-badge'),
  panelEngine: document.querySelector('#panel-engine'),
  panelAgent: document.querySelector('#panel-agent'),
  panelSettings: document.querySelector('#panel-settings'),
  panelStop: document.querySelector('#panel-stop'),
  panelStopLabel: document.querySelector('#panel-stop-label'),
  panelMode: document.querySelector('#panel-mode'),
  panelModeLabel: document.querySelector('#panel-mode-label'),
  panelSpeak: document.querySelector('#panel-speak'),
  panelCollapse: document.querySelector('#panel-collapse'),
  panelCinema: document.querySelector('#panel-cinema'),
  cinemaExit: document.querySelector('#cinema-exit'),
  panelHistory: document.querySelector('#panel-history'),
  panelLoader: document.querySelector('#panel-loader'),
  panelLoaderLabel: document.querySelector('#panel-loader-label'),
  panelSourceLine: document.querySelector('#panel-source-line'),
  panelTranslation: document.querySelector('#panel-translation'),
  panelPlaceholder: document.querySelector('#panel-placeholder'),
  panelError: document.querySelector('#panel-error-text'),
  panelActions: document.querySelector('#panel-actions'),
  panelRetry: document.querySelector('#panel-retry'),
  panelSwitch: document.querySelector('#panel-switch'),
  panelOpenSettings: document.querySelector('#panel-open-settings'),
  panelResizeHandle: document.querySelector('#panel-resize-handle'),
  panelTarget: document.querySelector('#panel-target'),
  panelTimer: document.querySelector('#panel-timer'),
  miniLevel: document.querySelector('#mini-level'),
  miniBars: [...document.querySelectorAll('.mini-level i')],
  menuSpeak: document.querySelector('#menu-speak-toggle'),
  menuSpeakLabel: document.querySelector('#menu-speak-label'),
  toast: document.querySelector('#ui-toast'),
  toolPanel: document.querySelector('#tool-panel'),
  toolHeader: document.querySelector('#tool-header'),
  toolTitle: document.querySelector('#tool-title'),
  toolKicker: document.querySelector('#tool-kicker'),
  toolClose: document.querySelector('#tool-close'),
  toolTextView: document.querySelector('#tool-text-view'),
  toolImageView: document.querySelector('#tool-image-view'),
  toolTextInput: document.querySelector('#tool-text-input'),
  toolTranslate: document.querySelector('#tool-translate'),
  toolClear: document.querySelector('#tool-clear'),
  toolTextStatus: document.querySelector('#tool-text-status'),
  toolTextOutput: document.querySelector('#tool-text-output'),
  toolSourceLabel: document.querySelector('#tool-source-label'),
  toolSourceText: document.querySelector('#tool-source-text'),
  toolTranslationLabel: document.querySelector('#tool-translation-label'),
  toolTranslationText: document.querySelector('#tool-translation-text'),
  toolTextError: document.querySelector('#tool-text-error'),
  toolExplain: document.querySelector('#tool-explain'),
  toolExplanation: document.querySelector('#tool-text-explanation'),
  toolSpeak: document.querySelector('#tool-speak'),
  toolShare: document.querySelector('#tool-share'),
  toolChat: document.querySelector('#tool-chat'),
  toolChatStream: document.querySelector('#tool-chat-stream'),
  toolChatInput: document.querySelector('#tool-chat-input'),
  toolChatSend: document.querySelector('#tool-chat-send'),
  toolReply: document.querySelector('#tool-reply'),
  toolReplyCard: document.querySelector('#tool-reply-card'),
  toolReplyTone: document.querySelector('#tool-reply-tone'),
  toolReplyList: document.querySelector('#tool-reply-list'),
  panelExplainRow: document.querySelector('#panel-explain-row'),
  panelExplain: document.querySelector('#panel-explain'),
  panelExplanation: document.querySelector('#panel-explanation'),
  toolTextPack: document.querySelector('#tool-text-pack'),
  toolModelActions: document.querySelector('#tool-model-actions'),
  toolModelAction: document.querySelector('#tool-model-action'),
  toolImagePack: document.querySelector('#tool-image-pack'),
  toolImagePick: document.querySelector('#tool-image-pick'),
  toolImagePaste: document.querySelector('#tool-image-paste'),
  toolImagePreview: document.querySelector('#tool-image-preview'),
  toolImage: document.querySelector('#tool-image'),
  toolImageOutput: document.querySelector('#tool-image-output'),
  toolImageResults: document.querySelector('#tool-image-results'),
  toolImageMeta: document.querySelector('#tool-image-meta'),
  imgAligned: document.querySelector('#img-aligned'),
  imgExpand: document.querySelector('#img-expand'),
  imgCopyAll: document.querySelector('#img-copy-all'),
  imgExportWord: document.querySelector('#img-export-word'),
  imgRerun: document.querySelector('#img-rerun'),
  imgCopySummary: document.querySelector('#img-copy-summary'),
  toolImageSource: document.querySelector('#tool-image-source'),
  toolImageTranslation: document.querySelector('#tool-image-translation'),
  toolImageSummary: document.querySelector('#tool-image-summary'),
  toolImageSummaryText: document.querySelector('#tool-image-summary-text'),
  toolImageHint: document.querySelector('#tool-image-hint'),
  toolImageError: document.querySelector('#tool-image-error'),
};

const STATE_LABELS = {
  idle: '已停止',
  connecting: '连接中',
  live: '实时翻译',
  stopping: '结束中',
  error: '需要处理',
};

const SOURCE_LABELS = {
  system: '媒体声音',
  mic: '麦克风',
};

const ENGINE_LABELS = {
  openai: 'OpenAI Realtime',
  deepseek: 'DeepSeek',
  custom: '自定义兼容接口',
  demo: '演示模式',
  local: 'Cyan 智能引擎',
};

const CAPTION_THROTTLE_MS = 80;
const MAX_HISTORY_ROWS = 3;

let settings = null;
let appState = null;
let caption = { current: { source: '', translation: '' }, previous: null, history: [] };
let menuOpen = false;
let menuScreen = 'primary';
let toastTimer = null;
let timerHandle = null;
let levelFrame = null;
let latestLevel = 0;
let captionRenderTimer = null;
let regionFrame = null;
let lastRegionKey = '';
let lastHistoryKey = '';
let lastSourceText = '';
let lastTranslationText = '';
let lastHistoryLength = 0;
let lastOrbToggleAt = 0;
let panelWidth = 620;
let panelOffsetX = 0;
let panelOffsetY = 0;
let panelCollapsed = false;
let displayMode = 'both';
let panelHidden = false;
let longTextMode = 'expand';
let panelInteraction = null;
let cinemaMode = false;
let cinemaDrag = null;
let cinemaWakeTimer = null;
let cinemaDimTimer = null;
let toolMode = null;
let toolBusy = false;
let lastToolText = '';
let lastToolResult = null;
let toolStreamState = null;
let chatTurns = [];
let chatBusy = false;
let lastToolImageResult = null;
let activeToolPack = null;

const drag = {
  down: false,
  active: false,
  startX: 0,
  startY: 0,
  pointerX: 0,
  pointerY: 0,
  anchorX: 0,
  anchorY: 0,
  suppressClick: false,
  suppressTimer: null,
  moveFrame: null,
};

const RADIAL_RADIUS = 118;

/**
 * Lay the primary menu out on a circle using polar coordinates. The angle for
 * each item lives in data-angle; CSS only animates the resulting --x/--y
 * translation, which keeps the open/close transition GPU-friendly.
 */
function layoutRadialMenu() {
  for (const [index, item] of el.menuItems.entries()) {
    const degrees = Number(item.dataset.angle) || 0;
    const radians = (degrees * Math.PI) / 180;
    const x = Math.round(Math.cos(radians) * RADIAL_RADIUS * 100) / 100;
    const y = Math.round(Math.sin(radians) * RADIAL_RADIUS * 100) / 100;
    item.style.setProperty('--x', `${x}px`);
    item.style.setProperty('--y', `${y}px`);
    item.style.setProperty('--open-delay', `${index * 24}ms`);
    item.style.setProperty(
      '--close-delay',
      `${Math.max(0, (el.menuItems.length - 1 - index) * 24)}ms`,
    );
  }
}

layoutRadialMenu();

function setRootSource(source) {
  const effective = source || appState?.source || settings?.audioSource || 'system';
  el.panelSourceBadge.textContent = SOURCE_LABELS[effective] || SOURCE_LABELS.system;
  el.toolClose.addEventListener('click', (event) => {
  event.stopPropagation();
  closeToolPanel();
});
el.toolTranslate.addEventListener('click', (event) => {
  event.stopPropagation();
  void translateToolText();
});
el.toolClear.addEventListener('click', () => {
  if (toolBusy) return;
  el.toolTextInput.value = '';
  el.toolTextOutput.hidden = true;
  el.toolTextStatus.textContent = '';
  showToolError(el.toolTextError, '');
  el.toolTextInput.focus();
});
el.toolTextInput.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    void translateToolText();
  }
});
window.cyantrans.on('localPackProgress', (progress) => {
  if (!activeToolPack || !progress) return;
  if (progress.from !== activeToolPack.from || progress.to !== activeToolPack.to) return;
  const percent = Number.isFinite(progress.percent) ? Math.round(progress.percent) : 0;
  setToolPackBusy(activeToolPack.kind, true, `下载中 ${percent}%`);
});
el.toolImagePick.addEventListener('click', () => void pickToolImage());
el.toolImagePaste.addEventListener('click', () => void pasteToolImage());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && toolMode) {
    event.preventDefault();
    closeToolPanel();
  }
});

for (const choice of el.speechChoices) {
    choice.classList.toggle('is-current', choice.dataset.source === effective);
  }
}

function setEngineLabel() {
  const configuredEngine = settings?.engine;
  const engine =
    appState?.engine ||
    (configuredEngine === 'local'
      ? 'local'
      : configuredEngine === 'demo'
        ? 'demo'
        : ['openai', 'deepseek', 'custom'].includes(configuredEngine)
          ? configuredEngine
          : null);
  let label = engine ? ENGINE_LABELS[engine] || engine : '待机';
  if (engine === 'local' && appState?.pivotUsed) label += ' · 经英语中转';
  el.panelEngine.dataset.engine = engine || 'idle';
  el.panelEngine.textContent = label;
}

function applySettings(nextSettings) {
  if (!nextSettings) return;
  settings = nextSettings;
  const translationSize = Number(nextSettings.fontSize) || 28;
  const sourceSize = Math.max(11, Math.round(translationSize * 0.49));
  document.documentElement.style.setProperty('--translation-size', `${translationSize}px`);
  document.documentElement.style.setProperty('--source-size', `${sourceSize}px`);
  document.documentElement.style.setProperty('--panel-alpha', String(nextSettings.backgroundOpacity ?? 0.82));
  panelWidth = clamp(Number(nextSettings.panelWidth) || 620, 420, 700);
  panelOffsetX = clamp(Number(nextSettings.panelOffsetX) || 0, -320, 320);
  panelOffsetY = clamp(Number(nextSettings.panelOffsetY) || 0, -320, 320);
  panelCollapsed = Boolean(nextSettings.panelCollapsed);
  panelHidden = Boolean(nextSettings.panelHidden);
  longTextMode = nextSettings.longTextMode === 'scroll' ? 'scroll' : 'expand';
  displayMode = ['source', 'both', 'translation'].includes(nextSettings.displayMode)
    ? nextSettings.displayMode
    : 'both';
  applyPanelLayout();
  applyDisplayMode();
  window.cyantrans.setLongTextMode?.(longTextMode).catch?.(() => {});
  el.panelTarget.textContent = labelForLanguage(nextSettings.targetLanguage);
  setRootSource(appState?.source || nextSettings.audioSource);
  setEngineLabel();
  updateMenuSelection();
  updateTtsControls();
  renderPanel();
  scheduleInteractiveRegions();
}

const TTS_LANGS = {
  zh: 'zh-CN',
  zt: 'zh-TW',
  en: 'en-US',
  ja: 'ja-JP',
  fr: 'fr-FR',
  de: 'de-DE',
  la: 'la',
  ru: 'ru-RU',
  ko: 'ko-KR',
};

let ttsQueue = [];
let ttsSpeaking = false;
let ttsUnavailableNotified = false;

function updateTtsControls() {
  const enabled = Boolean(settings?.readAloud);
  const systemAudio = appState?.source === 'system';
  const disabled = systemAudio;
  const title = systemAudio
    ? '系统音频来源下禁用朗读，避免朗读声被再次捕获'
    : enabled
      ? '字幕 + 朗读（点击关闭）'
      : '仅字幕（点击朗读译文）';
  el.panelSpeak.disabled = disabled;
  el.panelSpeak.classList.toggle('is-on', enabled && !disabled);
  el.panelSpeak.title = title;
  el.panelSpeak.setAttribute('aria-label', title);
  el.panelSpeak.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  el.menuSpeak.disabled = disabled;
  el.menuSpeak.classList.toggle('is-on', enabled && !disabled);
  el.menuSpeak.title = title;
  el.menuSpeak.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  el.menuSpeakLabel.textContent = enabled ? '字幕+朗读' : '仅字幕';
  if (!enabled || systemAudio) cancelTts();
}

function cancelTts() {
  ttsQueue = [];
  ttsSpeaking = false;
  if (window.speechSynthesis) window.speechSynthesis.cancel();
}

function speakNext() {
  if (ttsSpeaking || !ttsQueue.length) return;
  if (!window.speechSynthesis) {
    if (!ttsUnavailableNotified) {
      ttsUnavailableNotified = true;
      showToast('当前系统不支持本地语音朗读。', true);
    }
    ttsQueue = [];
    return;
  }
  const item = ttsQueue.shift();
  const utterance = new SpeechSynthesisUtterance(item.text);
  utterance.lang = TTS_LANGS[item.targetLanguage] || item.targetLanguage || 'zh-CN';
  utterance.rate = clamp(Number(settings?.ttsRate) || 1, 0.5, 2);
  utterance.volume = 1;
  ttsSpeaking = true;
  utterance.onend = utterance.onerror = () => {
    ttsSpeaking = false;
    setTimeout(speakNext, 80);
  };
  window.speechSynthesis.speak(utterance);
}

function enqueueTts(payload) {
  if (!settings?.readAloud || appState?.source === 'system') return;
  const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
  if (!text) return;
  ttsQueue.push({
    text: text.slice(0, 2000),
    targetLanguage: payload.targetLanguage || settings?.targetLanguage || 'zh',
  });
  speakNext();
}

async function toggleReadAloud() {
  if (appState?.source === 'system') {
    showToast('系统音频来源下已禁用朗读，避免朗读声被再次捕获。', true);
    return;
  }
  const next = !Boolean(settings?.readAloud);
  settings = { ...(settings || {}), readAloud: next };
  updateTtsControls();
  try {
    await window.cyantrans.saveSettings({ readAloud: next });
  } catch (error) {
    settings = { ...(settings || {}), readAloud: !next };
    updateTtsControls();
    showToast(error.message || '无法切换朗读。', true);
  }
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function applyPanelLayout() {
  document.documentElement.style.setProperty('--panel-width', `${panelWidth}px`);
  document.documentElement.style.setProperty('--panel-offset-x', `${panelOffsetX}px`);
  document.documentElement.style.setProperty('--panel-offset-y', `${panelOffsetY}px`);
  el.panel.classList.toggle('is-collapsed', panelCollapsed);
  el.panelCollapse.setAttribute('aria-expanded', panelCollapsed ? 'false' : 'true');
  el.panelCollapse.title = panelCollapsed ? '展开字幕' : '折叠字幕';
  el.panelCollapse.setAttribute('aria-label', el.panelCollapse.title);
  scheduleInteractiveRegions();
}

const DISPLAY_MODE_LABELS = {
  source: { short: '原', title: '只看原文' },
  both: { short: '双', title: '原文 + 译文' },
  translation: { short: '译', title: '只看译文' },
};

function applyDisplayMode() {
  const mode = DISPLAY_MODE_LABELS[displayMode] || DISPLAY_MODE_LABELS.both;
  el.panel.dataset.displayMode = displayMode;
  el.panelModeLabel.textContent = mode.short;
  el.panelMode.title = `字幕模式：${mode.title}（点击切换）`;
  el.panelMode.setAttribute('aria-label', el.panelMode.title);
}

function cycleDisplayMode() {
  const order = ['source', 'both', 'translation'];
  const next = order[(order.indexOf(displayMode) + 1) % order.length] || 'both';
  displayMode = next;
  settings = { ...(settings || {}), displayMode: next };
  applyDisplayMode();
  renderPanel();
  window.cyantrans.saveSettings({ displayMode: next }).catch(() => {
    // The next settings broadcast will restore the persisted mode.
  });
}

function savePanelLayout() {
  window.cyantrans
    ?.saveSettings({
      panelWidth: Math.round(panelWidth),
      panelOffsetX: Math.round(panelOffsetX),
      panelOffsetY: Math.round(panelOffsetY),
      panelCollapsed,
    })
    .catch(() => {});
}

/**
 * The main process polls the cursor against these CSS-pixel rectangles. Keeping
 * hit testing here means the canvas can grow for subtitles without ever having
 * to resize the transparent window.
 */
function scheduleInteractiveRegions() {
  if (regionFrame) return;
  regionFrame = requestAnimationFrame(() => {
    regionFrame = null;
    publishInteractiveRegions();
  });
}

function publishInteractiveRegions() {
  if (!window.cyantrans?.setInteractiveRegions) return;
  const orbRect = el.orb.getBoundingClientRect();
  const menuRect = el.menuDisk.getBoundingClientRect();
  const panelRect = el.panel.getBoundingClientRect();
  const panelInteractive =
    !settings?.clickThrough && el.panel.classList.contains('is-visible');
  const toolRect = el.toolPanel.getBoundingClientRect();
  const toolInteractive = Boolean(el.toolPanel && !el.toolPanel.hidden);
  const cinemaRect = el.panel.getBoundingClientRect();
  const cinemaExitRect = el.cinemaExit?.hidden ? null : el.cinemaExit?.getBoundingClientRect();
  const cinemaActive = Boolean(cinemaMode);

  const regions = {
    orb: {
      x: orbRect.left - 4,
      y: orbRect.top - 4,
      width: orbRect.width + 8,
      height: orbRect.height + 8,
      circle: true,
    },
    menu: menuOpen
      ? {
          x: menuRect.left,
          y: menuRect.top,
          width: menuRect.width,
          height: menuRect.height,
          circle: true,
        }
      : null,
    panel: panelInteractive
      ? {
          x: panelRect.left,
          y: panelRect.top,
          width: panelRect.width,
          height: panelRect.height,
        }
      : null,
    tool: toolInteractive
      ? {
          x: toolRect.left,
          y: toolRect.top,
          width: toolRect.width,
          height: toolRect.height,
        }
      : null,
    cinema: cinemaActive
      ? {
          x: cinemaRect.left,
          y: cinemaRect.top,
          width: cinemaRect.width,
          height: cinemaRect.height,
        }
      : null,
    cinemaExit: cinemaExitRect
      ? {
          x: cinemaExitRect.left,
          y: cinemaExitRect.top,
          width: cinemaExitRect.width,
          height: cinemaExitRect.height,
        }
      : null,
  };
  const key = JSON.stringify(regions);
  if (key === lastRegionKey) return;
  lastRegionKey = key;
  window.cyantrans.setInteractiveRegions(regions);
}

function labelForLanguage(code) {
  const names = {
    zh: '简体中文',
    zt: '繁體中文',
    la: 'Latina',
    en: 'English',
    ja: '日本語',
    ko: '한국어',
    es: 'Español',
    fr: 'Français',
    de: 'Deutsch',
    pt: 'Português',
    ru: 'Русский',
    it: 'Italiano',
    ar: 'العربية',
    hi: 'हिन्दी',
    th: 'ไทย',
    vi: 'Tiếng Việt',
    id: 'Bahasa Indonesia',
    tr: 'Türkçe',
    nl: 'Nederlands',
    pl: 'Polski',
    uk: 'Українська',
  };
  return names[code] || code || '简体中文';
}

function setState(nextState) {
  if (!nextState) return;
  const previousState = appState?.state;
  appState = nextState;
  const state = nextState.state || 'idle';
  el.root.dataset.state = state;
  el.panelStateLabel.textContent = STATE_LABELS[state] || state;
  el.panelSourceBadge.textContent = SOURCE_LABELS[nextState.source] || SOURCE_LABELS[settings?.audioSource] || SOURCE_LABELS.system;
  el.panelTarget.textContent = nextState.targetLanguageLabel || labelForLanguage(nextState.targetLanguage || settings?.targetLanguage);
  setEngineLabel();
  updatePanelStopButton();
  updateMenuSelection();

  if (state === 'live') startTimer();
  else stopTimer();

  if (state !== 'live') setLevel(0);

  renderPanel(state);
  setRootSource(nextState.source);
  updateTtsControls();
  if (state !== 'live' && state !== 'connecting') cancelTts();
  updateStacking();

  if (previousState !== state) {
    logUiEvent('state', `${previousState || 'none'} -> ${state}`);
  }
}

function captionHistory() {
  const history = Array.isArray(caption?.history)
    ? caption.history.filter((entry) => entry?.source || entry?.translation)
    : [];
  if (history.length) return history;
  return caption?.previous?.source || caption?.previous?.translation
    ? [caption.previous]
    : [];
}

function renderHistory(rows, enabled, flashLatest = false) {
  const visibleRows = enabled ? rows.slice(-MAX_HISTORY_ROWS) : [];
  const key = visibleRows
    .map((entry) => `${entry.source || ''}\u0000${entry.translation || ''}`)
    .join('\u0001');
  if (key === lastHistoryKey) return;
  lastHistoryKey = key;
  el.panelHistory.replaceChildren();
  for (const [index, entry] of visibleRows.entries()) {
    const row = document.createElement('p');
    row.className = 'history-row';
    row.dataset.source = entry.source || '';
    row.dataset.translation = entry.translation || '';
    if (flashLatest && index === visibleRows.length - 1) {
      row.classList.add('is-fresh');
    }
    const source = document.createElement('span');
    source.className = 'history-source';
    source.textContent = entry.source || '';
    const translation = document.createElement('span');
    translation.className = 'history-translation';
    translation.textContent = entry.translation || entry.source || '';
    row.append(source, translation);
    el.panelHistory.append(row);
  }
  el.panelHistory.hidden = visibleRows.length === 0;
}

function animateCaptionEntry(node, text, previousText, enabled = true) {
  if (!enabled || !node || !text) return;
  const freshLine = !previousText || !text.startsWith(previousText);
  if (!freshLine) return;
  node.classList.remove('is-caption-in');
  // Force a style flush so a new line restarts the same CSS animation.
  void node.offsetWidth;
  node.classList.add('is-caption-in');
  node.addEventListener(
    'animationend',
    () => node.classList.remove('is-caption-in'),
    { once: true },
  );
}

function renderTranslationText(text) {
  const target = el.panelTranslation;
  target.textContent = '';
  target.classList.remove('is-marquee');
  if (!text) return;
  if (longTextMode !== 'scroll' || typeof document === 'undefined') {
    target.textContent = text;
    return;
  }
  const track = document.createElement('span');
  track.className = 'marquee-track';
  const first = document.createElement('span');
  first.className = 'marquee-copy';
  first.textContent = text;
  const second = document.createElement('span');
  second.className = 'marquee-copy';
  second.setAttribute('aria-hidden', 'true');
  second.textContent = text;
  track.append(first, second);
  target.append(track);
  target.classList.add('is-marquee');
  requestAnimationFrame(() => {
    if (!target.isConnected || !first.offsetWidth) return;
    if (first.scrollWidth <= target.clientWidth) {
      target.classList.remove('is-marquee');
      target.textContent = text;
      return;
    }
    track.style.setProperty('--marquee-shift', `-${first.scrollWidth + 28}px`);
    track.style.animationDuration = `${Math.max(9, Math.min(32, first.scrollWidth / 38))}s`;
  });
}
function renderPanel(state = appState?.state) {
  const current = caption?.current || { source: '', translation: '' };
  const history = captionHistory();
  const hasCurrent = Boolean(current.source || current.translation);
  const latestHistory = history.at(-1) || null;
  const mainCaption = hasCurrent ? current : latestHistory;
  const historyRows = hasCurrent ? history : history.slice(0, -1);
  const hasCaption = Boolean(
    mainCaption?.source || mainCaption?.translation || historyRows.length,
  );
  const isError = state === 'error';
  const awaitingModel =
    awaitingModelPrompt ||
    (isError &&
      /模型|核心组件|下载核心|whisper|语音核心/iu.test(
        String(appState?.error || appState?.detail || ''),
      ));
  const isBusy = state === 'connecting' || state === 'live' || state === 'stopping';
  const shouldShow = !panelHidden && (isBusy || isError || hasCaption);

  el.panel.dataset.longText = longTextMode;
  el.panel.classList.toggle('is-visible', shouldShow);
  el.panel.setAttribute('aria-hidden', shouldShow ? 'false' : 'true');

  const historyLength = history.length;
  const flashFinalized = historyLength > lastHistoryLength;
  lastHistoryLength = historyLength;
  renderHistory(
    historyRows,
    settings?.showPrevious !== false,
    flashFinalized && hasCurrent,
  );
  const sourceText = mainCaption?.source || '';
  const translationText = mainCaption?.translation || '';
  animateCaptionEntry(el.panelSourceLine, sourceText, lastSourceText);
  renderTranslationText(translationText);
  animateCaptionEntry(
    el.panelTranslation,
    translationText,
    lastTranslationText,
    longTextMode !== 'scroll',
  );
  lastSourceText = sourceText;
  lastTranslationText = translationText;
  if (flashFinalized && !hasCurrent && translationText) {
    el.panelTranslation.classList.add('is-finalized');
    el.panelTranslation.addEventListener(
      'animationend',
      () => el.panelTranslation.classList.remove('is-finalized'),
      { once: true },
    );
  }
  el.panelSourceLine.hidden =
    displayMode === 'translation' || !mainCaption?.source;
  el.panelTranslation.hidden =
    displayMode === 'source' || !mainCaption?.translation;

  const canExplain = Boolean(mainCaption?.source || mainCaption?.translation);
  if (el.panelExplainRow) el.panelExplainRow.hidden = !canExplain;
  if (!canExplain && el.panelExplanation) el.panelExplanation.hidden = true;

  el.panelError.hidden = !isError || awaitingModel;
  el.panelError.textContent = isError && !awaitingModel
    ? appState?.error || appState?.detail || '翻译暂时不可用，请检查权限后重试。'
    : '';

  const localLoading = state === 'connecting' && Boolean(appState?.local);
  const showPlaceholder = awaitingModel || (!hasCaption && !isError && !localLoading);
  el.panelLoader.hidden = !localLoading;
  if (localLoading && el.panelLoaderLabel) {
    el.panelLoaderLabel.textContent = appState?.detail || 'Cyan 正在思考…';
  }
  el.panelPlaceholder.hidden = !showPlaceholder;
  if (showPlaceholder) {
    el.panelPlaceholder.textContent = awaitingModel
      ? awaitingModelMessage
      : state === 'connecting'
        ? '正在打开音频并连接翻译…'
        : state === 'live'
          ? '正在聆听，字幕即将出现…'
          : state === 'stopping'
            ? '正在结束会话…'
            : '字幕已准备好。';
  }

  const showActions =
    awaitingModelPrompt || (!awaitingModel && (isError || (showPlaceholder && state === 'live')));
  el.panelActions.hidden = !showActions;
  el.panelRetry.hidden = awaitingModelPrompt || !isError;
  el.panelOpenSettings.hidden = awaitingModelPrompt ? false : !isError;
  el.panelSwitch.hidden = awaitingModelPrompt || !showActions;
  el.panelOpenSettings.textContent = awaitingModelPrompt ? '去下载' : '打开设置';

  el.root.dataset.panelVisible = shouldShow ? 'true' : 'false';
  updateStacking();
  scheduleInteractiveRegions();
}

function updateMenuSelection() {
  const state = appState?.state || 'idle';
  const active =
    state === 'live' ||
    state === 'connecting' ||
    (menuOpen && menuScreen === 'speech');
  function toolErrorText(error) {
  const text = String(error?.message || error || '')
    .replace(/^Error invoking remote method '[^']+':\s*/u, '')
    .replace(/^ToolsError:\s*/u, '')
    .trim();
  if (/本地语言包未就绪|缺少离线语言包/u.test(text)) {
    return '本地语言包尚未安装。请在设置 → 本地语言包中下载，或导入本地语言包。';
  }
  if (/未能把文本翻译|untranslated_output|无法完成该目标语言|语言直译/iu.test(text)) {
    return 'Cyan 暂时无法完成该语言直译。请切换到深度版，或在设置中改用云端 API。';
  }
  if (/未能把文本翻译|untranslated_output|无法完成该目标语言|语言直译/iu.test(text)) {
    return 'Cyan 暂时无法完成该语言直译。请切换到深度版，或在设置中改用云端 API。';
  }
  if (/核心组件未就绪|智能引擎未就绪|模型未就绪|agent_model_missing|本地 AI 模型/iu.test(text)) {
    return 'Cyan 核心组件尚未就绪。请下载/导入核心组件后重试。';
  }
  if (/WorkerRequestError|worker|spawn|python|ModuleNotFound/iu.test(text)) {
    return 'Cyan 暂时无法回答，请检查网络或本地组件。';
  }
  return 'Cyan 暂时无法回答，请检查网络或本地组件。';
}

function setToolModelActionVisible(visible) {
  if (el.toolModelActions) el.toolModelActions.hidden = !visible;
}

function isModelError(message) {
  return /核心组件未就绪|智能引擎未就绪|模型未就绪|agent_model_missing|本地 AI 模型|模型加载失败|未能把文本翻译|untranslated_output|语言直译/iu.test(
    String(message || ''),
  );
}

function isPackError(message) {
  return /本地语言包|缺少离线语言包|language pack|pack_missing/iu.test(String(message || ''));
}

function setToolPackBusy(kind, busy, label = '下载语言包') {
  const button = kind === 'text' ? el.toolTextPack : el.toolImagePack;
  if (!button) return;
  button.classList.toggle('is-loading', Boolean(busy));
  button.disabled = Boolean(busy);
  const text = button.querySelector('span:last-child');
  if (text) text.textContent = busy ? label : '下载语言包';
}

async function downloadToolPack(kind) {
  if (activeToolPack) return;
  let settings;
  try {
    settings = await window.cyantrans.getSettings();
  } catch {
    settings = null;
  }
  const from = settings?.localSourceLanguage || 'en';
  const to = settings?.targetLanguage || 'zh';
  activeToolPack = { kind, from, to };
  setToolPackBusy(kind, true);
  try {
    await window.cyantrans.localPackDownload(from, to);
    setToolPackBusy(kind, false);
    if (kind === 'text') {
      await translateToolText();
    } else if (lastToolImageResult) {
      const result = await window.cyantrans.translateText(lastToolImageResult.source);
      if (result?.agent?.notice) showToast(result.agent.notice, false, 3200);
      lastToolImageResult = {
        ...lastToolImageResult,
        translation: result.translation,
        translationError: '',
      };
      renderToolImageResult(lastToolImageResult);
    }
  } catch (error) {
    const message = toolErrorText(error) || '语言包下载失败。';
    if (kind === 'text') showToolError(el.toolTextError, message);
    else showToolError(el.toolImageError, message);
  } finally {
    activeToolPack = null;
    setToolPackBusy(kind, false);
  }
}

// Keep the native click-through region in sync when the tool panel grows or shrinks.
if (typeof ResizeObserver === 'function' && el.toolPanel) {
  const toolRegionObserver = new ResizeObserver(() => scheduleInteractiveRegions());
  toolRegionObserver.observe(el.toolPanel);
}

function setToolBusy(busy) {
  toolBusy = Boolean(busy);
  if (el.toolTranslate) {
    el.toolTranslate.classList.toggle('is-loading', toolBusy);
    el.toolTranslate.disabled = toolBusy;
  }
  if (el.toolClear) el.toolClear.disabled = toolBusy;
  if (el.toolImagePick) {
    el.toolImagePick.disabled = toolBusy;
    el.toolImagePick.classList.toggle('is-loading', toolBusy);
  }
  if (el.toolImagePreview) {
    el.toolImagePreview.classList.toggle('is-scanning', toolBusy && toolMode === 'image');
  }
  try {
    window.cyantrans.reportActivity?.({
      active: toolBusy,
      label: toolBusy ? (toolMode === 'image' ? '识别中' : '翻译中') : '',
      sub: toolBusy ? (toolMode === 'image' ? '图片识别' : '文本翻译') : '',
    }).catch?.(() => {});
  } catch {
    // Activity reporting is best effort.
  }
  if (el.toolImagePaste) {
    el.toolImagePaste.disabled = toolBusy;
    el.toolImagePaste.classList.toggle('is-loading', toolBusy);
  }
}

function legacyCyanBeginToolTextStream(text, requestId) {
  if (!el.toolTextOutput || !requestId) return;
  toolStreamState = { requestId, text: '', hasChunk: false };
  el.toolTextOutput.hidden = false;
  el.toolTextOutput.classList.add('is-cyan-streaming');
  el.toolSourceText.textContent = text;
  el.toolSourceLabel.hidden = displayMode === 'translation';
  el.toolSourceText.hidden = displayMode === 'translation';
  el.toolTranslationText.textContent = '';
  el.toolTranslationLabel.hidden = true;
  el.toolTranslationText.hidden = true;
  el.toolTextStatus.textContent = 'Cyan 正在思考…';
}

function legacyCyanApplyToolTextStream(payload) {
  if (!toolStreamState || !el.toolTextOutput) return;
  if (payload?.requestId !== toolStreamState.requestId) return;
  const text = String(payload?.text || '');
  if (payload?.reset) {
    toolStreamState.text = '';
    toolStreamState.hasChunk = false;
    el.toolTranslationText.textContent = '';
    el.toolTranslationLabel.hidden = true;
    el.toolTranslationText.hidden = true;
  }
  if (!text) return;
  toolStreamState.text = text;
  toolStreamState.hasChunk = true;
  el.toolTextOutput.hidden = false;
  el.toolTranslationText.textContent = text;
  el.toolTranslationLabel.hidden = displayMode === 'source';
  el.toolTranslationText.hidden = displayMode === 'source';
  el.toolTextStatus.textContent = 'Cyan 正在输出…';
}

function legacyCyanEndToolTextStream() {
  if (!toolStreamState) return;
  toolStreamState = null;
  el.toolTextOutput?.classList.remove('is-cyan-streaming');
}

function showToolError(node, message) {
  if (!node) return;
  node.hidden = !message;
  node.textContent = message || '';
}

function renderToolTextResult(result) {
  if (!result) return;
  lastToolResult = result;
  const source = String(result.source || '');
  const translation = String(result.translation || '');
  el.toolTextOutput.hidden = false;
  el.toolSourceText.textContent = source;
  el.toolTranslationText.textContent = translation;
  el.toolSourceLabel.hidden = displayMode === 'translation';
  el.toolSourceText.hidden = displayMode === 'translation';
  el.toolTranslationLabel.hidden = displayMode === 'source' || !translation;
  el.toolTranslationText.hidden = displayMode === 'source' || !translation;
  if (el.toolChat) el.toolChat.hidden = false;
  if (el.toolShare) el.toolShare.hidden = false;
  if (el.toolReply) el.toolReply.hidden = false;
  if (result.agent?.notice) showToast(result.agent.notice, false, 3800);
  el.toolTextStatus.textContent = result.agent?.fallbackUsed
    ? 'Cyan 备用引擎'
    : result.engine === 'demo'
      ? '演示模式'
      : 'Cyan 本地引擎';
  setToolModelActionVisible(false);
}

function renderToolImageResult(result) {
  if (!result) return;
  if (result.agent?.notice) showToast(result.agent.notice, false, 3200);
  lastToolImageResult = result;
  el.toolImagePreview.hidden = !result.preview;
  if (result.preview) el.toolImage.src = result.preview;
  if (el.toolImageResults) el.toolImageResults.hidden = false;
  renderImageAligned(result);
  const summary = result.summary || result.summaryError || '';
  if (el.toolImageSummary) el.toolImageSummary.hidden = !summary;
  if (el.toolImageSummaryText) el.toolImageSummaryText.textContent = summary;
  el.toolImageHint.textContent = result.translationError
    ? 'OCR 完成；翻译不可用。'
    : 'OCR 完成，可在右侧查看原文、译文与 Cyan 摘要。';
  if (el.toolImageMeta) {
    el.toolImageMeta.textContent = `OCR · ${result.ocrEngine || '本地'} · ${((result.size || 0) / 1024).toFixed(0)} KB`;
  }
  if (el.toolImagePack) {
    el.toolImagePack.hidden = !result.translationError || !isPackError(result.translationError);
  }
  showToolError(el.toolImageError, '');
}

function openToolPanel(mode) {
  closeMenu({ restoreScreen: true });
  toolMode = mode;
  const image = mode === 'image';
  el.toolPanel.hidden = false;
  el.toolPanel.setAttribute('aria-hidden', 'false');
  el.toolTextView.hidden = image;
  el.toolImageView.hidden = !image;
  el.toolTitle.textContent = image ? '图片识别' : '文本翻译';
  el.toolKicker.textContent = image ? 'IMAGE · OCR' : 'TEXT · TRANSLATE';
  el.root.classList.add('tool-open');
  showToolError(el.toolTextError, '');
  showToolError(el.toolImageError, '');
  setToolModelActionVisible(false);
  window.cyantrans.setOverlayFocusable?.(true).catch?.(() => {});
  if (image) {
    window.cyantrans.setImagePasteCapture?.(true).catch?.(() => {});
    window.cyantrans.ocrStatus?.().then((status) => {
      if (!status?.available) {
        showToolError(el.toolImageError, 'Cyan 识别核心尚未就绪；请重新安装应用或下载识别核心。');
      } else if (el.toolImageHint) {
        el.toolImageHint.textContent = `Cyan 识别核心已就绪（${status.languages.join(' + ')}）；单张图片不超过 5 MB。`;
      }
    }).catch?.(() => {});
  } else {
    window.cyantrans.setImagePasteCapture?.(false).catch?.(() => {});
    requestAnimationFrame(() => el.toolTextInput?.focus());
  }
  scheduleInteractiveRegions();
}

function closeToolPanel() {
  if (!el.toolPanel || el.toolPanel.hidden) return;
  el.toolPanel.hidden = true;
  el.toolPanel.setAttribute('aria-hidden', 'true');
  el.root.classList.remove('tool-open');
  toolMode = null;
  window.cyantrans.setImagePasteCapture?.(false).catch?.(() => {});
  window.cyantrans.setOverlayFocusable?.(false).catch?.(() => {});
  scheduleInteractiveRegions();
}

async function translateToolText() {
  if (toolBusy) return;
  const text = el.toolTextInput?.value.trim() || '';
  showToolError(el.toolTextError, '');
  setToolModelActionVisible(false);
  if (el.toolTextPack) el.toolTextPack.hidden = true;
  el.toolTextOutput.hidden = true;
  lastToolResult = null;
  if (el.toolExplanation) el.toolExplanation.hidden = true;
  if (!text) {
    showToolError(el.toolTextError, '请输入需要翻译的文本。');
    return;
  }
  setToolBusy(true);
  try {
    lastToolText = text;
    const requestId = `cyan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (settings?.engine === 'local') cyanBeginToolTextStream(text, requestId);
    const result = await window.cyantrans.translateText(text, requestId);
    cyanEndToolTextStream();
    if (el.toolTextPack) el.toolTextPack.hidden = true;
    renderToolTextResult(result);
  } catch (error) {
    const message = toolErrorText(error) || '文本翻译失败。';
    showToolError(el.toolTextError, message);
    setToolModelActionVisible(isModelError(message));
    if (el.toolTextPack) el.toolTextPack.hidden = !isPackError(message);
    cyanEndToolTextStream();
  } finally {
    setToolBusy(false);
  }
}

async function pickToolImage() {
  if (toolBusy) return;
  showToolError(el.toolImageError, '');
  if (el.toolImagePack) el.toolImagePack.hidden = true;
  setToolBusy(true);
  try {
    const result = await window.cyantrans.pickImage();
    if (result) renderToolImageResult(result);
  } catch (error) {
    showToolError(el.toolImageError, toolErrorText(error) || '图片识别失败。');
  } finally {
    setToolBusy(false);
  }
}

async function pasteToolImage() {
  if (toolBusy) return;
  showToolError(el.toolImageError, '');
  if (el.toolImagePack) el.toolImagePack.hidden = true;
  setToolBusy(true);
  try {
    const result = await window.cyantrans.readClipboardImage();
    if (result) renderToolImageResult(result);
  } catch (error) {
    showToolError(el.toolImageError, toolErrorText(error) || '剪贴板图片识别失败。');
  } finally {
    setToolBusy(false);
  }
}

for (const item of el.menuItems) {
    if (item.dataset.action !== 'speech') continue;
    item.classList.toggle('is-selected', active);
    if (active) item.setAttribute('aria-current', 'true');
    else item.removeAttribute('aria-current');
  }
}

function updatePanelStopButton() {
  const state = appState?.state || 'idle';
  const isPlaying = state === 'live' || state === 'connecting' || state === 'stopping';
  el.panelStop.title = isPlaying ? '停止识别' : '重新开始';
  el.panelStop.setAttribute('aria-label', el.panelStop.title);
  el.panelStopLabel.textContent = isPlaying ? '停止' : '重试';
}

function updateStacking() {
  // The panel and orb are separate interactive islands. When the radial menu
  // closes, the subtitle panel remains and keeps receiving subtitle updates.
  el.root.dataset.hasPanel = el.panel.classList.contains('is-visible') ? 'true' : 'false';
}

function renderCaption(snapshot) {
  if (!snapshot) return;
  caption = snapshot;
  if (captionRenderTimer) return;
  captionRenderTimer = setTimeout(() => {
    captionRenderTimer = null;
    renderPanel();
  }, CAPTION_THROTTLE_MS);
}

function startTimer() {
  stopTimer();
  const tick = () => {
    const startedAt = appState?.startedAt;
    if (!startedAt) {
      el.panelTimer.textContent = '00:00';
      return;
    }
    const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    el.panelTimer.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  };
  tick();
  timerHandle = setInterval(tick, 1000);
}

function stopTimer() {
  if (timerHandle) clearInterval(timerHandle);
  timerHandle = null;
  if (appState?.state !== 'live') el.panelTimer.textContent = '00:00';
}

function setLevel(level) {
  latestLevel = Math.max(0, Math.min(1, Number(level) || 0));
  document.documentElement.style.setProperty('--audio-level', latestLevel.toFixed(3));
  if (levelFrame) cancelAnimationFrame(levelFrame);
  levelFrame = requestAnimationFrame(() => {
    const shaped = Math.min(1, Math.sqrt(latestLevel * 3.4));
    const factors = [0.55, 1, 0.72, 0.86];
    el.miniBars.forEach((bar, index) => {
      const scale = 0.18 + shaped * factors[index];
      bar.style.transform = `scaleY(${scale.toFixed(3)})`;
    });
    el.miniLevel.classList.toggle('is-active', shaped > 0.04);
  });
}

function isMenuOpen() {
  return menuOpen;
}

function setMenuScreen(screen) {
  menuScreen = screen === 'speech' ? 'speech' : 'primary';
  el.root.dataset.screen = menuScreen;
  updateActiveSourceChoice();
  updateMenuSelection();
}

function updateActiveSourceChoice() {
  const currentSource = appState?.source || settings?.audioSource || 'system';
  el.toolClose.addEventListener('click', (event) => {
  event.stopPropagation();
  closeToolPanel();
});
el.toolTranslate.addEventListener('click', (event) => {
  event.stopPropagation();
  void translateToolText();
});
el.toolClear.addEventListener('click', () => {
  if (toolBusy) return;
  el.toolTextInput.value = '';
  el.toolTextOutput.hidden = true;
  el.toolTextStatus.textContent = '';
  showToolError(el.toolTextError, '');
  el.toolTextInput.focus();
});
el.toolTextInput.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    void translateToolText();
  }
});
window.cyantrans.on('localPackProgress', (progress) => {
  if (!activeToolPack || !progress) return;
  if (progress.from !== activeToolPack.from || progress.to !== activeToolPack.to) return;
  const percent = Number.isFinite(progress.percent) ? Math.round(progress.percent) : 0;
  setToolPackBusy(activeToolPack.kind, true, `下载中 ${percent}%`);
});
el.toolImagePick.addEventListener('click', () => void pickToolImage());
el.toolImagePaste.addEventListener('click', () => void pasteToolImage());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && toolMode) {
    event.preventDefault();
    closeToolPanel();
  }
});

for (const choice of el.speechChoices) {
    choice.classList.toggle('is-current', choice.dataset.source === currentSource);
  }
}

function openMenu(screen = 'primary') {
  if (menuOpen) {
    setMenuScreen(screen);
    return;
  }
  menuOpen = true;
  setMenuScreen(screen);
  el.root.classList.add('menu-open');
  el.root.dataset.menu = 'open';
  el.menuDisk.setAttribute('aria-hidden', 'false');
  el.orb.setAttribute('aria-expanded', 'true');
  el.orb.setAttribute('aria-label', '点击收起菜单，按住拖动青译圆盘');
  updateMenuSelection();
  hideToast();
  window.cyantrans.setMenuOpen(true);
  scheduleInteractiveRegions();
  window.cyantrans.logUiEvent('menu-open', screen);
}

function closeMenu({ restoreScreen = false } = {}) {
  if (!menuOpen) return;
  menuOpen = false;
  el.root.classList.remove('menu-open');
  el.root.dataset.menu = 'closed';
  el.menuDisk.setAttribute('aria-hidden', 'true');
  el.orb.setAttribute('aria-expanded', 'false');
  el.orb.setAttribute('aria-label', '打开青译菜单，按住可拖动');
  updateMenuSelection();
  window.cyantrans.setMenuOpen(false);
  scheduleInteractiveRegions();
  if (restoreScreen) {
    // Let the closing animation finish before resetting the secondary screen.
    setTimeout(() => {
      if (!menuOpen) setMenuScreen('primary');
    }, 300);
  }
  window.cyantrans.logUiEvent('menu-close', menuScreen);
}

function showToast(message, isError = false, duration = 2200) {
  clearTimeout(toastTimer);
  el.toast.textContent = message;
  el.toast.classList.toggle('is-error', isError);
  el.toast.hidden = false;
  // Restart the CSS animation.
  el.toast.style.animation = 'none';
  void el.toast.offsetWidth;
  el.toast.style.animation = '';
  toastTimer = setTimeout(hideToast, duration);
}

function hideToast() {
  clearTimeout(toastTimer);
  toastTimer = null;
  el.toast.hidden = true;
}

function isErrorModelMessage(value) {
  return /模型|核心组件|whisper|语音核心/iu.test(String(value || ''));
}

function logUiEvent(event, detail) {
  try {
    window.cyantrans.logUiEvent(event, detail || '');
  } catch {
    // Logging must never break UI interaction.
  }
}

const MODEL_PROMPT_MESSAGE = '请先在设置中下载 Cyan 核心组件，才能开启实时字幕。';
let awaitingModelPrompt = false;
let awaitingModelMessage = MODEL_PROMPT_MESSAGE;

function modelPromptText(message) {
  const text = String(message || '');
  // Keep the whisper-specific wording when the speech core is the blocker.
  return /语音核心|Whisper/iu.test(text) ? text : MODEL_PROMPT_MESSAGE;
}

function showModelPrompt(message) {
  awaitingModelPrompt = true;
  awaitingModelMessage = modelPromptText(message);
  el.root.dataset.state = 'idle';
  el.panel.classList.add('is-visible');
  el.panel.setAttribute('aria-hidden', 'false');
  el.panelError.hidden = true;
  el.panelError.textContent = '';
  el.panelPlaceholder.hidden = false;
  el.panelPlaceholder.textContent = awaitingModelMessage;
  el.panelActions.hidden = false;
  el.panelRetry.hidden = true;
  el.panelSwitch.hidden = true;
  el.panelOpenSettings.hidden = false;
  el.panelOpenSettings.textContent = '去下载';
  if (el.panelStateLabel) el.panelStateLabel.textContent = '待下载';
  el.panelSourceLine.hidden = true;
  el.panelTranslation.hidden = true;
  scheduleInteractiveRegions();
}

function clearModelPrompt() {
  awaitingModelPrompt = false;
  el.panelOpenSettings.textContent = '打开设置';
}

async function modelsReadyOrPrompt() {
  try {
    const preflight = await window.cyantrans.modelsPreflight?.();
    if (preflight && preflight.ok === false) {
      showModelPrompt(preflight.message);
      return false;
    }
  } catch {
    // A failed preflight must not block the normal start path.
  }
  return true;
}

async function chooseSource(source) {
  if (!['mic', 'system'].includes(source)) return;
  const sameActiveSource =
    appState?.state === 'live' && appState?.source === source;
  closeMenu({ restoreScreen: true });
  if (sameActiveSource) {
    renderPanel();
    return;
  }

  if (!(await modelsReadyOrPrompt())) return;
  el.root.dataset.state = 'connecting';
  el.panelStateLabel.textContent = '连接中';
  el.panelSourceBadge.textContent = SOURCE_LABELS[source];
  el.panelPlaceholder.textContent =
    source === 'mic' ? '正在打开麦克风…' : '正在捕获系统声音…';
  el.panelPlaceholder.hidden = false;
  el.panelError.hidden = true;
  el.panel.classList.add('is-visible');
  el.panel.setAttribute('aria-hidden', 'false');

  try {
    const result = await window.cyantrans.startSession({ source });
    if (result && result.ok === false) {
      if (result.code === 'MODEL_MISSING') {
        showModelPrompt(result.message);
        return;
      }
      throw new Error(result.message || '无法开始识别。');
    }
    clearModelPrompt();
  } catch (error) {
    const message = cleanPanelMessage(error?.message);
    if (/Error invoking remote method|MODEL_MISSING/i.test(String(error?.message || ''))) {
      showModelPrompt(isErrorModelMessage(message) ? message : awaitingModelMessage);
      return;
    }
    el.panelError.hidden = false;
    el.panelError.textContent = message || '无法开始识别。';
    if (appState?.state !== 'error') {
      el.root.dataset.state = 'error';
      el.panelStateLabel.textContent = '需要处理';
      el.panelPlaceholder.hidden = true;
      el.panel.classList.add('is-visible');
    }
  }
}

const ORB_MARGIN = 42;

function clampOrbPosition(x, y) {
  return {
    x: Math.max(ORB_MARGIN, Math.min(window.innerWidth - ORB_MARGIN, x)),
    y: Math.max(ORB_MARGIN, Math.min(window.innerHeight - ORB_MARGIN, y)),
  };
}

function setOrbPosition(x, y) {
  const next = clampOrbPosition(x, y);
  el.root.style.setProperty('--orb-x', `${next.x}px`);
  el.root.style.setProperty('--orb-y', `${next.y}px`);
  scheduleInteractiveRegions();
}

function scheduleDragMove(event) {
  drag.pointerX = event.clientX;
  drag.pointerY = event.clientY;
  if (drag.moveFrame) return;
  drag.moveFrame = requestAnimationFrame(() => {
    drag.moveFrame = null;
    if (!drag.active) return;
    setOrbPosition(
      drag.anchorX + (drag.pointerX - drag.startX),
      drag.anchorY + (drag.pointerY - drag.startY),
    );
  });
}

function onPointerMove(event) {
  if (!drag.down) return;
  const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
  if (!drag.active && distance > 5) {
    drag.active = true;
    el.orb.classList.add('is-dragging');
    drag.anchorX = el.radialAnchor.getBoundingClientRect().left;
    drag.anchorY = el.radialAnchor.getBoundingClientRect().top;
  }
  // Only the orb's CSS anchor moves; the transparent BrowserWindow and the
  // subtitle panel stay exactly where they are.
  if (drag.active) scheduleDragMove(event);
}

function onPointerUp(event) {
  if (!drag.down) return;
  drag.down = false;
  const wasDragging = drag.active;
  drag.active = false;
  if (drag.moveFrame) {
    cancelAnimationFrame(drag.moveFrame);
    drag.moveFrame = null;
  }
  el.orb.classList.remove('is-dragging');
  try {
    el.orb.releasePointerCapture(event.pointerId);
  } catch {
    // Capture may already have been released.
  }
  if (wasDragging) {
    drag.suppressClick = true;
    clearTimeout(drag.suppressTimer);
    drag.suppressTimer = setTimeout(() => {
      drag.suppressClick = false;
    }, 280);
    scheduleInteractiveRegions();
  }
}

el.orb.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  drag.down = true;
  drag.active = false;
  drag.startX = event.clientX;
  drag.startY = event.clientY;
  drag.pointerX = event.clientX;
  drag.pointerY = event.clientY;
  drag.anchorX = el.radialAnchor.getBoundingClientRect().left;
  drag.anchorY = el.radialAnchor.getBoundingClientRect().top;
  try {
    el.orb.setPointerCapture(event.pointerId);
  } catch {
    // Pointer capture is best-effort; normal pointermove still works.
  }
});

// Listen at the window level: once the transparent window starts moving, the
// pointer can leave the 68px orb before pointer capture settles. Window-level
// listeners keep the drag alive and make it follow the cursor reliably.
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerUp);

el.orb.addEventListener('click', (event) => {
  event.stopPropagation();
  if (drag.suppressClick) {
    drag.suppressClick = false;
    clearTimeout(drag.suppressTimer);
    return;
  }
  const now = performance.now();
  if (now - lastOrbToggleAt < 280) return;
  lastOrbToggleAt = now;
  // Clicking the center while expanded collapses the disk; drags are already
  // suppressed above and continue to work as a window move gesture.
  if (menuOpen) {
    closeMenu({ restoreScreen: true });
    return;
  }
  openMenu('primary');
});

window.addEventListener('resize', () => {
  const current = el.radialAnchor.getBoundingClientRect();
  setOrbPosition(current.left, current.top);
  scheduleInteractiveRegions();
});

el.backdrop.addEventListener('click', () => closeMenu({ restoreScreen: true }));

el.menuDisk.addEventListener('click', (event) => event.stopPropagation());

el.menuClose.addEventListener('click', (event) => {
  event.stopPropagation();
  closeMenu({ restoreScreen: true });
});

function toolErrorText(error) {
  const text = String(error?.message || error || '')
    .replace(/^Error invoking remote method '[^']+':\s*/u, '')
    .replace(/^ToolsError:\s*/u, '')
    .trim();
  if (/本地语言包未就绪|缺少离线语言包/u.test(text)) {
    return '本地语言包尚未安装。请在设置 → 本地语言包中下载，或导入本地语言包。';
  }
  if (/未能把文本翻译|untranslated_output|无法完成该目标语言|语言直译/iu.test(text)) {
    return 'Cyan 暂时无法完成该语言直译。请切换到深度版，或在设置中改用云端 API。';
  }
  if (/未能把文本翻译|untranslated_output|无法完成该目标语言|语言直译/iu.test(text)) {
    return 'Cyan 暂时无法完成该语言直译。请切换到深度版，或在设置中改用云端 API。';
  }
  if (/核心组件未就绪|智能引擎未就绪|模型未就绪|agent_model_missing|本地 AI 模型/iu.test(text)) {
    return 'Cyan 核心组件尚未就绪。请下载/导入核心组件后重试。';
  }
  if (/WorkerRequestError|worker|spawn|python|ModuleNotFound/iu.test(text)) {
    return 'Cyan 暂时无法回答，请检查网络或本地组件。';
  }
  return 'Cyan 暂时无法回答，请检查网络或本地组件。';
}

function isPackError(message) {
  return /本地语言包|缺少离线语言包|language pack|pack_missing/iu.test(String(message || ''));
}

function setToolPackBusy(kind, busy, label = '下载语言包') {
  const button = kind === 'text' ? el.toolTextPack : el.toolImagePack;
  if (!button) return;
  button.classList.toggle('is-loading', Boolean(busy));
  button.disabled = Boolean(busy);
  const text = button.querySelector('span:last-child');
  if (text) text.textContent = busy ? label : '下载语言包';
}

async function downloadToolPack(kind) {
  if (activeToolPack) return;
  let settings;
  try {
    settings = await window.cyantrans.getSettings();
  } catch {
    settings = null;
  }
  const from = settings?.localSourceLanguage || 'en';
  const to = settings?.targetLanguage || 'zh';
  activeToolPack = { kind, from, to };
  setToolPackBusy(kind, true);
  try {
    await window.cyantrans.localPackDownload(from, to);
    setToolPackBusy(kind, false);
    if (kind === 'text') {
      await translateToolText();
    } else if (lastToolImageResult) {
      const result = await window.cyantrans.translateText(lastToolImageResult.source);
      if (result?.agent?.notice) showToast(result.agent.notice, false, 3200);
      lastToolImageResult = {
        ...lastToolImageResult,
        translation: result.translation,
        translationError: '',
      };
      renderToolImageResult(lastToolImageResult);
    }
  } catch (error) {
    const message = toolErrorText(error) || '语言包下载失败。';
    if (kind === 'text') showToolError(el.toolTextError, message);
    else showToolError(el.toolImageError, message);
  } finally {
    activeToolPack = null;
    setToolPackBusy(kind, false);
  }
}

// Keep the native click-through region in sync when the tool panel grows or shrinks.
if (typeof ResizeObserver === 'function' && el.toolPanel) {
  const toolRegionObserver = new ResizeObserver(() => scheduleInteractiveRegions());
  toolRegionObserver.observe(el.toolPanel);
}

function setToolBusy(busy) {
  toolBusy = Boolean(busy);
  if (el.toolTranslate) {
    el.toolTranslate.classList.toggle('is-loading', toolBusy);
    el.toolTranslate.disabled = toolBusy;
  }
  if (el.toolClear) el.toolClear.disabled = toolBusy;
  if (el.toolImagePick) {
    el.toolImagePick.disabled = toolBusy;
    el.toolImagePick.classList.toggle('is-loading', toolBusy);
  }
  if (el.toolImagePreview) {
    el.toolImagePreview.classList.toggle('is-scanning', toolBusy && toolMode === 'image');
  }
  try {
    window.cyantrans.reportActivity?.({
      active: toolBusy,
      label: toolBusy ? (toolMode === 'image' ? '识别中' : '翻译中') : '',
      sub: toolBusy ? (toolMode === 'image' ? '图片识别' : '文本翻译') : '',
    }).catch?.(() => {});
  } catch {
    // Activity reporting is best effort.
  }
  if (el.toolImagePaste) {
    el.toolImagePaste.disabled = toolBusy;
    el.toolImagePaste.classList.toggle('is-loading', toolBusy);
  }
}

function showToolError(node, message) {
  if (!node) return;
  node.hidden = !message;
  node.textContent = message || '';
}

function renderToolTextResult(result) {
  if (!result) return;
  lastToolResult = result;
  const source = String(result.source || '');
  const translation = String(result.translation || '');
  el.toolTextOutput.hidden = false;
  el.toolSourceText.textContent = source;
  el.toolTranslationText.textContent = translation;
  el.toolSourceLabel.hidden = displayMode === 'translation';
  el.toolSourceText.hidden = displayMode === 'translation';
  el.toolTranslationLabel.hidden = displayMode === 'source' || !translation;
  el.toolTranslationText.hidden = displayMode === 'source' || !translation;
  if (el.toolChat) el.toolChat.hidden = false;
  if (el.toolShare) el.toolShare.hidden = false;
  if (el.toolReply) el.toolReply.hidden = false;
  if (result.agent?.notice) showToast(result.agent.notice, false, 3800);
  el.toolTextStatus.textContent = result.agent?.fallbackUsed
    ? 'Cyan 备用引擎'
    : result.engine === 'demo'
      ? '演示模式'
      : 'Cyan 本地引擎';
  setToolModelActionVisible(false);
}

function renderToolImageResult(result) {
  if (!result) return;
  if (result.agent?.notice) showToast(result.agent.notice, false, 3200);
  lastToolImageResult = result;
  el.toolImagePreview.hidden = !result.preview;
  if (result.preview) el.toolImage.src = result.preview;
  if (el.toolImageResults) el.toolImageResults.hidden = false;
  renderImageAligned(result);
  const summary = result.summary || result.summaryError || '';
  if (el.toolImageSummary) el.toolImageSummary.hidden = !summary;
  if (el.toolImageSummaryText) el.toolImageSummaryText.textContent = summary;
  el.toolImageHint.textContent = result.translationError
    ? 'OCR 完成；翻译不可用。'
    : 'OCR 完成，可在右侧查看原文、译文与 Cyan 摘要。';
  if (el.toolImageMeta) {
    el.toolImageMeta.textContent = `OCR · ${result.ocrEngine || '本地'} · ${((result.size || 0) / 1024).toFixed(0)} KB`;
  }
  if (el.toolImagePack) {
    el.toolImagePack.hidden = !result.translationError || !isPackError(result.translationError);
  }
  showToolError(el.toolImageError, '');
}

function openToolPanel(mode) {
  closeMenu({ restoreScreen: true });
  toolMode = mode;
  const image = mode === 'image';
  el.toolPanel.hidden = false;
  el.toolPanel.setAttribute('aria-hidden', 'false');
  el.toolTextView.hidden = image;
  el.toolImageView.hidden = !image;
  el.toolTitle.textContent = image ? '图片识别' : '文本翻译';
  el.toolKicker.textContent = image ? 'IMAGE · OCR' : 'TEXT · TRANSLATE';
  el.root.classList.add('tool-open');
  showToolError(el.toolTextError, '');
  showToolError(el.toolImageError, '');
  window.cyantrans.setOverlayFocusable?.(true).catch?.(() => {});
  if (image) {
    window.cyantrans.setImagePasteCapture?.(true).catch?.(() => {});
    window.cyantrans.ocrStatus?.().then((status) => {
      if (!status?.available) {
        showToolError(el.toolImageError, 'Cyan 识别核心尚未就绪；请重新安装应用或下载识别核心。');
      } else if (el.toolImageHint) {
        el.toolImageHint.textContent = `Cyan 识别核心已就绪（${status.languages.join(' + ')}）；单张图片不超过 5 MB。`;
      }
    }).catch?.(() => {});
  } else {
    window.cyantrans.setImagePasteCapture?.(false).catch?.(() => {});
    requestAnimationFrame(() => el.toolTextInput?.focus());
  }
  scheduleInteractiveRegions();
}

function closeToolPanel() {
  if (!el.toolPanel || el.toolPanel.hidden) return;
  el.toolPanel.hidden = true;
  el.toolPanel.setAttribute('aria-hidden', 'true');
  el.root.classList.remove('tool-open');
  toolMode = null;
  window.cyantrans.setImagePasteCapture?.(false).catch?.(() => {});
  window.cyantrans.setOverlayFocusable?.(false).catch?.(() => {});
  scheduleInteractiveRegions();
}

async function translateToolText() {
  if (toolBusy) return;
  const text = el.toolTextInput?.value.trim() || '';
  showToolError(el.toolTextError, '');
  if (el.toolTextPack) el.toolTextPack.hidden = true;
  el.toolTextOutput.hidden = true;
  if (!text) {
    showToolError(el.toolTextError, '请输入需要翻译的文本。');
    return;
  }
  setToolBusy(true);
  try {
    lastToolText = text;
    const requestId = `cyan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (settings?.engine === 'local') cyanBeginToolTextStream(text, requestId);
    const result = await window.cyantrans.translateText(text, requestId);
    cyanEndToolTextStream();
    if (el.toolTextPack) el.toolTextPack.hidden = true;
    renderToolTextResult(result);
  } catch (error) {
    const message = toolErrorText(error) || '文本翻译失败。';
    showToolError(el.toolTextError, message);
    setToolModelActionVisible(isModelError(message));
    if (el.toolTextPack) el.toolTextPack.hidden = !isPackError(message);
    cyanEndToolTextStream();
  } finally {
    setToolBusy(false);
  }
}

async function pickToolImage() {
  if (toolBusy) return;
  showToolError(el.toolImageError, '');
  if (el.toolImagePack) el.toolImagePack.hidden = true;
  setToolBusy(true);
  try {
    const result = await window.cyantrans.pickImage();
    if (result) renderToolImageResult(result);
  } catch (error) {
    showToolError(el.toolImageError, toolErrorText(error) || '图片识别失败。');
  } finally {
    setToolBusy(false);
  }
}

async function pasteToolImage() {
  if (toolBusy) return;
  showToolError(el.toolImageError, '');
  if (el.toolImagePack) el.toolImagePack.hidden = true;
  setToolBusy(true);
  try {
    const result = await window.cyantrans.readClipboardImage();
    if (result) renderToolImageResult(result);
  } catch (error) {
    showToolError(el.toolImageError, toolErrorText(error) || '剪贴板图片识别失败。');
  } finally {
    setToolBusy(false);
  }
}

for (const item of el.menuItems) {
  item.addEventListener('click', (event) => {
    event.stopPropagation();
    const action = item.dataset.action;
    if (action === 'speech') {
      setMenuScreen('speech');
      updateActiveSourceChoice();
      logUiEvent('menu-action', 'speech');
      return;
    }
    if (action === 'text' || action === 'image') {
      openToolPanel(action);
      logUiEvent('menu-action', action);
      return;
    }
    if (action === 'settings') {
      closeMenu({ restoreScreen: true });
      window.cyantrans.openSettings().catch((error) => showToast(error.message, true));
      logUiEvent('menu-action', 'settings');
    }
  });
}

el.toolClose.addEventListener('click', (event) => {
  event.stopPropagation();
  closeToolPanel();
});
el.toolTranslate.addEventListener('click', (event) => {
  event.stopPropagation();
  void translateToolText();
});
el.toolClear.addEventListener('click', () => {
  if (toolBusy) return;
  el.toolTextInput.value = '';
  el.toolTextOutput.hidden = true;
  el.toolTextStatus.textContent = '';
  showToolError(el.toolTextError, '');
  el.toolTextInput.focus();
});
el.toolTextInput.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    void translateToolText();
  }
});
window.cyantrans.on('localPackProgress', (progress) => {
  if (!activeToolPack || !progress) return;
  if (progress.from !== activeToolPack.from || progress.to !== activeToolPack.to) return;
  const percent = Number.isFinite(progress.percent) ? Math.round(progress.percent) : 0;
  setToolPackBusy(activeToolPack.kind, true, `下载中 ${percent}%`);
});
el.toolImagePick.addEventListener('click', () => void pickToolImage());
el.toolImagePaste.addEventListener('click', () => void pasteToolImage());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && toolMode) {
    event.preventDefault();
    closeToolPanel();
  }
});

for (const choice of el.speechChoices) {
  choice.addEventListener('click', (event) => {
    event.stopPropagation();
    void chooseSource(choice.dataset.source);
  });
}

el.speechBack.addEventListener('click', (event) => {
  event.stopPropagation();
  setMenuScreen('primary');
});

el.panelSettings.addEventListener('click', () => {
  window.cyantrans.openSettings().catch((error) => showToast(error.message, true));
});

el.panelStop.addEventListener('click', async () => {
  const state = appState?.state;
  if (state === 'live' || state === 'connecting' || state === 'stopping') {
    try {
      await window.cyantrans.stopSession();
      renderPanel();
    } catch (error) {
      showToast(error.message || '无法停止识别。', true);
    }
    return;
  }

  try {
    await window.cyantrans.startSession({ source: appState?.source || settings?.audioSource });
  } catch (error) {
    showToast(error.message || '无法开始识别。', true, 3200);
  }
});

async function retrySession() {
  if (!(await modelsReadyOrPrompt())) return;
  try {
    const result = await window.cyantrans.startSession({
      source: appState?.source || settings?.audioSource,
    });
    if (result && result.ok === false) {
      if (result.code === 'MODEL_MISSING') {
        showModelPrompt(result.message);
        return;
      }
      showToast(result.message || '无法开始识别。');
      return;
    }
    clearModelPrompt();
  } catch (error) {
    showToast(cleanPanelMessage(error?.message) || '无法开始识别。');
  }
}

function cleanPanelMessage(value) {
  return String(value || '')
    .replace(/^Error invoking remote method '[^']+':\s*/u, '')
    .replace(/^Error:\s*/u, '')
    .replace(/\r?\n\s*at\s+[\s\S]*$/u, '')
    .trim();
}

el.panelRetry.addEventListener('click', () => void retrySession());

el.panelSwitch.addEventListener('click', () => {
  openMenu('speech');
});

el.panelOpenSettings.addEventListener('click', () => {
  const open = awaitingModelPrompt
    ? window.cyantrans.openAgentModelSettings?.() || Promise.resolve()
    : window.cyantrans.openSettings();
  Promise.resolve(open).catch(() => showToast('暂时无法打开设置。'));
});

el.panelMode.addEventListener('click', (event) => {
  event.stopPropagation();
  cycleDisplayMode();
});

el.panelSpeak.addEventListener('click', (event) => {
  event.stopPropagation();
  void toggleReadAloud();
});

el.menuSpeak.addEventListener('click', (event) => {
  event.stopPropagation();
  void toggleReadAloud();
});

el.panelCollapse.addEventListener('click', (event) => {
  event.stopPropagation();
  panelCollapsed = !panelCollapsed;
  applyPanelLayout();
  savePanelLayout();
});

document.addEventListener('contextmenu', (event) => {
  if (!menuOpen) return;
  event.preventDefault();
  closeMenu({ restoreScreen: true });
});

function applyPanelPointerMove(clientX, clientY) {
  if (!panelInteraction) return;
  if (panelInteraction.type === 'resize') {
    const delta = clientX - panelInteraction.startX;
    panelWidth = clamp(
      panelInteraction.startWidth + delta,
      420,
      Math.min(700, window.innerWidth - 72),
    );
    applyPanelLayout();
    return;
  }

  const deltaX = clientX - panelInteraction.startX;
  const deltaY = clientY - panelInteraction.startY;
  // Allow the caption strip to reach every screen edge while keeping at
  // least one pixel of the panel inside the viewport.
  const maxLeft = Math.max(0, window.innerWidth - panelInteraction.rect.width);
  const maxTop = Math.max(0, window.innerHeight - panelInteraction.rect.height);
  const nextLeft = clamp(panelInteraction.rect.left + deltaX, 0, maxLeft);
  const nextTop = clamp(panelInteraction.rect.top + deltaY, 0, maxTop);
  panelOffsetX = panelInteraction.startOffsetX + (nextLeft - panelInteraction.rect.left);
  panelOffsetY = panelInteraction.startOffsetY + (nextTop - panelInteraction.rect.top);
  applyPanelLayout();
}

function onPanelPointerMove(event) {
  if (!panelInteraction || event.pointerId !== panelInteraction.pointerId) return;
  panelInteraction.latestX = event.clientX;
  panelInteraction.latestY = event.clientY;
  if (panelInteraction.moveFrame) return;
  panelInteraction.moveFrame = requestAnimationFrame(() => {
    if (!panelInteraction) return;
    panelInteraction.moveFrame = null;
    applyPanelPointerMove(panelInteraction.latestX, panelInteraction.latestY);
  });
}

function endPanelInteraction(event) {
  if (!panelInteraction) return;
  if (event && event.pointerId !== panelInteraction.pointerId) return;
  const interaction = panelInteraction;
  panelInteraction = null;
  if (interaction.moveFrame) cancelAnimationFrame(interaction.moveFrame);
  el.panel.classList.remove('is-panel-dragging', 'is-resizing');
  window.removeEventListener('pointermove', onPanelPointerMove);
  window.removeEventListener('pointerup', endPanelInteraction);
  window.removeEventListener('pointercancel', endPanelInteraction);
  try {
    if (interaction.captureTarget?.hasPointerCapture?.(interaction.pointerId)) {
      interaction.captureTarget.releasePointerCapture(interaction.pointerId);
    }
  } catch {
    // Pointer capture may already have been released.
  }
  window.cyantrans.endPanelInteraction?.();
  savePanelLayout();
}

function beginPanelInteraction(type, event) {
  if (menuOpen || event.button !== 0 || panelInteraction) return;
  event.preventDefault();
  event.stopPropagation();
  const rect = el.panel.getBoundingClientRect();
  panelInteraction = {
    type,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startWidth: panelWidth,
    startOffsetX: panelOffsetX,
    startOffsetY: panelOffsetY,
    rect,
    latestX: event.clientX,
    latestY: event.clientY,
    moveFrame: null,
    captureTarget: event.currentTarget,
  };
  el.panel.classList.toggle('is-panel-dragging', type === 'move');
  el.panel.classList.toggle('is-resizing', type === 'resize');
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch {
    // Window-level pointer listeners still provide a fallback.
  }
  window.cyantrans.beginPanelInteraction?.();
  window.addEventListener('pointermove', onPanelPointerMove);
  window.addEventListener('pointerup', endPanelInteraction);
  window.addEventListener('pointercancel', endPanelInteraction);
}

function bindPanelDragRegion(node) {
  node?.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    // Interactive controls must never start a window drag.
    if (event.target.closest('button, a, input, textarea, select, [data-no-drag]')) return;
    beginPanelInteraction('move', event);
  });
}

bindPanelDragRegion(el.panelTop);
bindPanelDragRegion(el.panelError);
bindPanelDragRegion(el.panelActions);
bindPanelDragRegion(el.panelHistory);

el.panelResizeHandle.addEventListener('pointerdown', (event) => {
  beginPanelInteraction('resize', event);
});

let resizeAnimationTimer = null;
window.cyantrans.on('overlayResize', () => {
  // Window resizes force the transparent compositor to reallocate its surface;
  // pause ambient loops until the bounds have settled.
  el.root.classList.add('is-window-resizing');
  clearTimeout(resizeAnimationTimer);
  resizeAnimationTimer = setTimeout(() => {
    el.root.classList.remove('is-window-resizing');
  }, 160);
});

window.cyantrans.on('menuClose', () => closeMenu({ restoreScreen: true }));
window.cyantrans.on('state', (state) => setState(state));
window.cyantrans.on('caption', (snapshot) => renderCaption(snapshot));
window.cyantrans.on('level', ({ level }) => setLevel(level));
window.cyantrans.on('settings', (nextSettings) => applySettings(nextSettings));
window.cyantrans.on('tts', (payload) => enqueueTts(payload));
window.cyantrans.on('agentStatus', (status) => {
  if (!el.panelAgent) return;
  const state = status?.state || 'idle';
  if (state === 'thinking' || state === 'loading') {
    el.panelAgent.hidden = false;
    el.panelAgent.textContent = state === 'loading' ? '✨ Cyan 正在思考…' : '✨ Cyan 正在润色…';
  } else {
    el.panelAgent.hidden = true;
  }
});

window.cyantrans.on('agentNotice', (notice) => {
  if (notice?.text) showToast(notice.text, false, 3200);
});

window.cyantrans.on('agentFinal', (result) => {
  if (!result) return;
  const apply = (entry) => {
    if (!entry) return;
    entry.source = result.source || entry.source;
    entry.translation = result.translation || entry.translation;
  };
  if (caption?.current && caption.current.source) {
    apply(caption.current);
  } else if (caption?.history?.length) {
    apply(caption.history[caption.history.length - 1]);
  }
  renderPanel();
});

window.cyantrans.on('imageResult', (result) => {
  if (toolMode === 'image' && !toolBusy) {
    renderToolImageResult(result);
    setToolBusy(false);
  }
});
window.cyantrans.on('imageError', (error) => {
  if (toolMode === 'image') {
    showToolError(el.toolImageError, toolErrorText(error) || '图片识别失败。');
    setToolBusy(false);
  }
});

window.cyantrans.on('notice', (notice) => {
  if (notice?.message) showToast(notice.message, Boolean(notice.error), 3600);
});

async function bootstrap() {
  try {
    const data = await window.cyantrans.bootstrap();
    applySettings(data.settings);
    if (data.caption) renderCaption(data.caption);
    setState(
      data.state || {
        state: 'idle',
        targetLanguage: data.settings?.targetLanguage,
      },
    );
    scheduleInteractiveRegions();
    requestAnimationFrame(() => el.root.classList.add('is-ready'));
    document.documentElement.dataset.ready = 'true';
  } catch (error) {
    showToast(error.message || '青译初始化失败。', true, 4000);
    requestAnimationFrame(() => el.root.classList.add('is-ready'));
  }
}

// The tool panel is a DOM panel inside the full-work-area transparent overlay.
// Native app-region drag would move the whole overlay, so drag the panel itself
// with viewport-clamped left/top. No window width/height is ever touched.
const toolPanelDrag = {
  active: false,
  startX: 0,
  startY: 0,
  offsetX: 0,
  offsetY: 0,
};

function toolPanelOffset() {
  if (!el.toolPanel) return { x: 0, y: 0 };
  const style = getComputedStyle(el.toolPanel);
  return {
    x: Number.parseFloat(style.getPropertyValue('--tool-dx')) || 0,
    y: Number.parseFloat(style.getPropertyValue('--tool-dy')) || 0,
  };
}

function applyToolPanelOffset(x, y) {
  if (!el.toolPanel) return;
  const margin = 8;
  const offset = toolPanelOffset();
  const rect = el.toolPanel.getBoundingClientRect();
  const baseLeft = rect.left - offset.x;
  const baseTop = rect.top - offset.y;
  const maxLeft = Math.max(margin, innerWidth - el.toolPanel.offsetWidth - margin);
  const maxTop = Math.max(margin, innerHeight - el.toolPanel.offsetHeight - margin);
  const left = Math.max(margin, Math.min(baseLeft + x, maxLeft));
  const top = Math.max(margin, Math.min(baseTop + y, maxTop));
  el.toolPanel.style.setProperty('--tool-dx', `${Math.round(left - baseLeft)}px`);
  el.toolPanel.style.setProperty('--tool-dy', `${Math.round(top - baseTop)}px`);
  emitInteractiveRegionsSoon();
}

const emitInteractiveRegionsSoon = (() => {
  let frame = null;
  return () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      scheduleInteractiveRegions();
    });
  };
})();

el.toolHeader?.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !el.toolPanel || el.toolPanel.hidden) return;
  if (event.target.closest('button, textarea, input, select, a')) return;
  const offset = toolPanelOffset();
  toolPanelDrag.active = true;
  toolPanelDrag.startX = event.clientX;
  toolPanelDrag.startY = event.clientY;
  toolPanelDrag.offsetX = offset.x;
  toolPanelDrag.offsetY = offset.y;
  el.toolPanel.classList.add('is-dragging');
  try {
    el.toolHeader.setPointerCapture(event.pointerId);
  } catch {
    // Window-level listeners are the fallback.
  }
  event.preventDefault();
});

function onToolPanelPointerMove(event) {
  if (!toolPanelDrag.active || !el.toolPanel) return;
  event.preventDefault();
  applyToolPanelOffset(
    toolPanelDrag.offsetX + event.clientX - toolPanelDrag.startX,
    toolPanelDrag.offsetY + event.clientY - toolPanelDrag.startY,
  );
}

function endToolPanelDrag(event) {
  if (!toolPanelDrag.active || !el.toolPanel) return;
  toolPanelDrag.active = false;
  // Keep transitions disabled for one frame so dropping the panel does not
  // animate from a stale position.
  requestAnimationFrame(() => el.toolPanel?.classList.remove('is-dragging'));
  try {
    if (el.toolHeader?.hasPointerCapture?.(event.pointerId)) {
      el.toolHeader.releasePointerCapture(event.pointerId);
    }
  } catch {
    // Ignore.
  }
  scheduleInteractiveRegions();
}

window.addEventListener('pointermove', onToolPanelPointerMove);
window.addEventListener('pointerup', endToolPanelDrag);
window.addEventListener('pointercancel', endToolPanelDrag);

// Clicking outside the text panel closes it. The overlay's transparent areas
// still pass through to the desktop; this covers clicks that reach the overlay.
document.addEventListener('pointerdown', (event) => {
  if (!toolMode || !el.toolPanel || el.toolPanel.hidden) return;
  if (event.target.closest?.('#tool-panel')) return;
  closeToolPanel();
}, true);

el.toolModelAction?.addEventListener('click', () => {
  closeToolPanel();
  window.cyantrans.openAgentModelSettings?.().catch(() => {
    showToast('无法打开模型设置，请从右上角“设置”进入。', true, 3600);
  });
});

// Top-level helpers used by translateToolText; an earlier duplicate block is
// scoped inside a render helper, so keep these definitions global.
function setToolModelActionVisible(visible) {
  if (el.toolModelActions) el.toolModelActions.hidden = !visible;
}

function isModelError(message) {
  return /核心组件未就绪|智能引擎未就绪|模型未就绪|agent_model_missing|本地 AI 模型|模型加载失败|未能把文本翻译|untranslated_output|语言直译/iu.test(
    String(message || ''),
  );
}

window.cyantrans.on('translateStream', cyanApplyToolTextStream);

let cyanToolStream = null;

function cyanBeginToolTextStream(text, requestId) {
  if (!el.toolTextOutput || !requestId) return;
  cyanToolStream = { requestId, text: '', hasChunk: false };
  chatTurns = [];
  renderToolChatStream();
  if (el.toolReply) el.toolReply.hidden = true;
  if (el.toolReplyCard) el.toolReplyCard.hidden = true;
  if (el.toolReplyList) el.toolReplyList.replaceChildren();
  if (el.toolReplyTone) el.toolReplyTone.textContent = '';
  el.toolTextOutput.hidden = false;
  el.toolTextOutput.classList.add('is-cyan-streaming');
  el.toolSourceText.textContent = text;
  el.toolSourceLabel.hidden = displayMode === 'translation';
  el.toolSourceText.hidden = displayMode === 'translation';
  el.toolTranslationText.textContent = '';
  el.toolTranslationLabel.hidden = true;
  el.toolTranslationText.hidden = true;
  el.toolTextStatus.textContent = 'Cyan 正在思考…';
}

function cyanApplyToolTextStream(payload) {
  if (!cyanToolStream || !el.toolTextOutput) return;
  if (payload?.requestId !== cyanToolStream.requestId) return;
  const text = String(payload?.text || '');
  if (payload?.reset) {
    cyanToolStream.text = '';
    cyanToolStream.hasChunk = false;
    el.toolTranslationText.textContent = '';
    el.toolTranslationLabel.hidden = true;
    el.toolTranslationText.hidden = true;
  }
  if (!text) return;
  cyanToolStream.text = text;
  cyanToolStream.hasChunk = true;
  el.toolTextOutput.hidden = false;
  el.toolTranslationText.textContent = text;
  el.toolTranslationLabel.hidden = displayMode === 'source';
  el.toolTranslationText.hidden = displayMode === 'source';
  el.toolTextStatus.textContent = 'Cyan 正在输出…';
}

function cyanEndToolTextStream() {
  if (!cyanToolStream) return;
  cyanToolStream = null;
  el.toolTextOutput?.classList.remove('is-cyan-streaming');
}

async function copyBilingual(source, translation) {
  const text = [String(source || '').trim(), String(translation || '').trim()]
    .filter(Boolean)
    .join('\n');
  if (!text) return;
  try {
    await window.cyantrans.copyText(text);
    showToast('✨ 已复制双语对照', false, 2200);
  } catch {
    showToast('复制失败，请重试。', true, 2200);
  }
}

function currentPanelEntry() {
  const current = caption?.current;
  if (current?.source || current?.translation) return current;
  return captionHistory().at(-1) || null;
}

async function explainPanelEntry() {
  const entry = currentPanelEntry();
  if (!entry?.source || !el.panelExplanation) return;
  el.panelExplanation.hidden = false;
  el.panelExplanation.textContent = 'Cyan 正在解释…';
  try {
    const result = await window.cyantrans.explainText({
      source: entry.source,
      translation: entry.translation,
    });
    el.panelExplanation.textContent = `Cyan：${result.explanation}`;
  } catch {
    el.panelExplanation.textContent = 'Cyan 暂时无法回答，请检查网络或本地组件。';
  }
}

async function explainCurrentToolResult() {
  const result = lastToolResult;
  if (!result?.source || !el.toolExplanation) return;
  el.toolExplanation.hidden = false;
  el.toolExplanation.textContent = 'Cyan 正在解释…';
  try {
    const payload = await window.cyantrans.explainText({
      source: result.source,
      translation: result.translation,
    });
    el.toolExplanation.textContent = `Cyan：${payload.explanation}`;
  } catch {
    el.toolExplanation.textContent = 'Cyan 暂时无法回答，请检查网络或本地组件。';
  }
}

el.panelExplain?.addEventListener('click', (event) => {
  event.stopPropagation();
  void explainPanelEntry();
});

el.toolExplain?.addEventListener('click', (event) => {
  event.stopPropagation();
  void explainCurrentToolResult();
});

el.panelHistory?.addEventListener('dblclick', (event) => {
  const row = event.target.closest?.('.history-row');
  if (row) void copyBilingual(row.dataset.source, row.dataset.translation);
});

for (const node of [el.panelSourceLine, el.panelTranslation]) {
  node?.addEventListener('dblclick', () => {
    const entry = currentPanelEntry();
    if (entry) void copyBilingual(entry.source, entry.translation);
  });
}

el.toolTextOutput?.addEventListener('dblclick', (event) => {
  if (event.target.closest?.('button')) return;
  const source = el.toolSourceText?.textContent || lastToolResult?.source;
  const translation = el.toolTranslationText?.textContent || lastToolResult?.translation;
  void copyBilingual(source, translation);
});

window.cyantrans.on('fullscreenChange', (payload) => {
  el.root?.classList.toggle('is-fullscreen-obscured', Boolean(payload?.fullscreen));
});

window.cyantrans.on('textToolShortcut', () => {
  if (toolMode === 'text' && el.toolPanel && !el.toolPanel.hidden) {
    closeToolPanel();
    return;
  }
  openToolPanel('text');
  requestAnimationFrame(() => el.toolTextInput?.focus());
});

let orbStealthState = { hovered: false, timer: null, hidden: false, edge: null };

function orbScreenEdge() {
  const rect = el.orb.getBoundingClientRect();
  const cx = window.screenX + rect.left + rect.width / 2;
  const cy = window.screenY + rect.top + rect.height / 2;
  const sw = window.screen.availWidth;
  const sh = window.screen.availHeight;
  const margin = 26;
  let best = null;
  const edges = [
    { name: 'left', distance: cx, dir: [-1, 0] },
    { name: 'right', distance: sw - cx, dir: [1, 0] },
    { name: 'top', distance: cy, dir: [0, -1] },
    { name: 'bottom', distance: sh - cy, dir: [0, 1] },
  ];
  for (const edge of edges) {
    if (edge.distance < margin && (!best || edge.distance < best.distance)) {
      best = edge;
    }
  }
  return best;
}

function orbCanStealth() {
  return !menuOpen && !(toolMode && !el.toolPanel.hidden) && !orbStealthState.hovered;
}

function wakeOrbFromStealth() {
  if (!orbStealthState.hidden) return;
  orbStealthState.hidden = false;
  el.root.classList.remove('is-stealth');
  el.root.dataset.stealthEdge = '';
}

function enterOrbStealth() {
  const edge = orbScreenEdge();
  if (!edge || !orbCanStealth()) return;
  orbStealthState.hidden = true;
  orbStealthState.edge = edge.name;
  el.root.dataset.stealthEdge = edge.name;
  el.root.classList.add('is-stealth');
  scheduleInteractiveRegions();
}

el.orb.addEventListener('pointerenter', () => {
  orbStealthState.hovered = true;
  if (orbStealthState.timer) {
    clearTimeout(orbStealthState.timer);
    orbStealthState.timer = null;
  }
  wakeOrbFromStealth();
});

el.orb.addEventListener('pointerleave', () => {
  orbStealthState.hovered = false;
  if (orbStealthState.timer) clearTimeout(orbStealthState.timer);
  orbStealthState.timer = setTimeout(() => {
    orbStealthState.timer = null;
    enterOrbStealth();
  }, 3000);
});

function snapOrbToNearestEdge() {
  const rect = el.orb.getBoundingClientRect();
  if (!rect.width) return;
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const candidates = [
    { edge: 'left', distance: centerX },
    { edge: 'right', distance: window.innerWidth - centerX },
    { edge: 'top', distance: centerY },
    { edge: 'bottom', distance: window.innerHeight - centerY },
  ].sort((a, b) => a.distance - b.distance);
  const edge = candidates[0].edge;
  const margin = 20;
  let x = centerX;
  let y = centerY;
  if (edge === 'left') x = margin;
  if (edge === 'right') x = window.innerWidth - margin;
  if (edge === 'top') y = margin;
  if (edge === 'bottom') y = window.innerHeight - margin;
  closeMenu({ restoreScreen: true });
  setOrbPosition(x, y);
  orbStealthState.hovered = false;
  // Tuck directly to the chosen edge: the normal stealth helper only triggers
  // when the orb already sits within a few pixels of an edge, which is not the
  // case right after moving it to the clamped margin.
  const tuck = () => {
    orbStealthState.hidden = true;
    orbStealthState.edge = edge;
    el.root.dataset.stealthEdge = edge;
    el.root.classList.add('is-stealth');
    scheduleInteractiveRegions();
  };
  tuck();
  setTimeout(tuck, 320).unref?.();
}

el.orb.addEventListener('dblclick', (event) => {
  event.preventDefault();
  event.stopPropagation();
  if (orbStealthState.hidden) return;
  snapOrbToNearestEdge();
});

window.addEventListener('pointermove', (event) => {
  if (!orbStealthState.hidden) return;
  const edge = orbStealthState.edge;
  const x = window.screenX + event.clientX;
  const y = window.screenY + event.clientY;
  const near =
    (edge === 'left' && x <= 8) ||
    (edge === 'right' && x >= window.screen.availWidth - 8) ||
    (edge === 'top' && y <= 8) ||
    (edge === 'bottom' && y >= window.screen.availHeight - 8);
  if (near) wakeOrbFromStealth();
});

window.cyantrans.on('textToolOpen', (payload) => {
  wakeOrbFromStealth();
  openToolPanel('text');
  if (payload?.source) el.toolTextInput.value = String(payload.source);
  if (payload?.translation) {
    lastToolResult = { source: payload.source, translation: payload.translation };
    renderToolTextResult(lastToolResult);
  } else {
    requestAnimationFrame(() => el.toolTextInput?.focus());
  }
});

function renderToolChatStream() {
  if (!el.toolChatStream) return;
  el.toolChatStream.replaceChildren();
  for (const turn of chatTurns) {
    if (turn.question) {
      const user = document.createElement('div');
      user.className = 'tool-chat-bubble is-user';
      user.textContent = turn.question;
      el.toolChatStream.append(user);
    }
    if (turn.answer) {
      const cyan = document.createElement('div');
      cyan.className = 'tool-chat-bubble is-cyan';
      cyan.textContent = turn.answer;
      el.toolChatStream.append(cyan);
    }
  }
  el.toolChatStream.scrollTop = el.toolChatStream.scrollHeight;
}

function speakToolTranslation() {
  const text = String(el.toolTranslationText?.textContent || '').trim();
  if (!text) return;
  if (!window.speechSynthesis) {
    showToast('当前系统不支持本地语音朗读。', true);
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text.slice(0, 2000));
  utterance.lang = TTS_LANGS[settings?.targetLanguage] || settings?.targetLanguage || 'zh-CN';
  utterance.rate = clamp(Number(settings?.ttsRate) || 1, 0.5, 2);
  utterance.volume = 1;
  window.speechSynthesis.speak(utterance);
}

async function sendToolChat() {
  if (chatBusy) return;
  const question = String(el.toolChatInput?.value || '').trim();
  if (!question) return;
  chatBusy = true;
  if (el.toolChatSend) el.toolChatSend.disabled = true;
  chatTurns.push({ question, answer: '' });
  renderToolChatStream();
  if (el.toolChatInput) el.toolChatInput.value = '';
  const pending = document.createElement('div');
  pending.className = 'tool-chat-bubble is-cyan is-pending';
  pending.textContent = 'Cyan 正在思考…';
  el.toolChatStream?.append(pending);
  try {
    const result = await window.cyantrans.chatText({
      question,
      context: {
        source: lastToolResult?.source || '',
        translation: lastToolResult?.translation || '',
      },
      turns: chatTurns.slice(0, -1).slice(-6),
    });
    chatTurns[chatTurns.length - 1].answer = result?.answer || '';
    pending.remove();
    renderToolChatStream();
  } catch (error) {
    pending.remove();
    chatTurns[chatTurns.length - 1].answer = 'Cyan 暂时无法回答，请检查网络或本地组件。';
    renderToolChatStream();
  } finally {
    chatBusy = false;
    if (el.toolChatSend) el.toolChatSend.disabled = false;
  }
}

el.toolSpeak?.addEventListener('click', (event) => {
  event.stopPropagation();
  speakToolTranslation();
});

el.toolChatSend?.addEventListener('click', () => {
  void sendToolChat();
});

el.toolChatInput?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    void sendToolChat();
  }
});

el.toolTextInput?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    void translateToolText();
  }
});

function buildToolShareCard(source, translation) {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 400;
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 600, 400);
  bg.addColorStop(0, '#06293b');
  bg.addColorStop(0.55, '#041c2b');
  bg.addColorStop(1, '#02101a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 600, 400);
  const glow = (x, y, radius, rgb, alpha) => {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(${rgb}, ${alpha})`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 600, 400);
  };
  glow(90, 330, 260, '52, 211, 153', 0.16);
  glow(520, 90, 300, '34, 211, 238', 0.18);
  ctx.fillStyle = 'rgba(148, 233, 246, 0.85)';
  ctx.font = '600 15px "Microsoft YaHei UI", sans-serif';
  ctx.fillText('青译 · CyanTrans', 34, 40);
  ctx.fillStyle = 'rgba(125, 170, 190, 0.9)';
  ctx.font = '12px "Microsoft YaHei UI", sans-serif';
  ctx.fillText('LOCAL AI · PRIVATE', 470, 40);
  const wrap = (text, x, y, maxWidth, lineHeight, maxLines) => {
    const chars = [...String(text || '')];
    const lines = [];
    let line = '';
    for (const char of chars) {
      if (ctx.measureText(line + char).width > maxWidth && line) {
        lines.push(line);
        line = char;
      } else {
        line += char;
      }
    }
    if (line) lines.push(line);
    lines.slice(0, maxLines).forEach((item, index) => {
      ctx.fillText(item, x, y + index * lineHeight);
    });
  };
  ctx.fillStyle = 'rgba(163, 213, 232, 0.95)';
  ctx.font = '13px "Microsoft YaHei UI", sans-serif';
  wrap(source, 34, 92, 532, 22, 3);
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
  ctx.beginPath();
  ctx.moveTo(34, 178);
  ctx.lineTo(566, 178);
  ctx.stroke();
  ctx.fillStyle = '#eafcff';
  ctx.font = '600 24px "Microsoft YaHei UI", sans-serif';
  wrap(translation, 34, 216, 532, 36, 3);
  ctx.beginPath();
  ctx.fillStyle = 'rgba(6, 60, 80, 0.9)';
  ctx.arc(528, 338, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(103, 232, 249, 0.9)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#9ff3ff';
  ctx.font = '700 22px "Microsoft YaHei UI", sans-serif';
  ctx.fillText('译', 514, 347);
  ctx.fillStyle = 'rgba(148, 233, 246, 0.8)';
  ctx.font = '11px "Microsoft YaHei UI", sans-serif';
  ctx.fillText('青译 CyanTrans', 436, 384);
  return canvas.toDataURL('image/png');
}

el.toolShare?.addEventListener('click', async (event) => {
  event.stopPropagation();
  const source = lastToolResult?.source || el.toolSourceText?.textContent || '';
  const translation = lastToolResult?.translation || el.toolTranslationText?.textContent || '';
  if (!source && !translation) return;
  try {
    const dataUrl = buildToolShareCard(source, translation);
    const result = await window.cyantrans.saveShareImage(dataUrl);
    showToast(`分享卡片已保存：${result?.path || ''}${result?.copied ? '（已复制到剪贴板）' : ''}`, false, 3600);
  } catch (error) {
    showToast(error?.message || '分享卡片生成失败。', true);
  }
});

function enterCinemaMode() {
  if (cinemaMode) return;
  cinemaMode = true;
  try {
    window.cyantrans.reportActivity?.({ active: true, label: '观影中', sub: '沉浸观影' }).catch?.(() => {});
  } catch {
    // Best effort.
  }
  closeMenu({ restoreScreen: true });
  closeToolPanel();
  el.root.classList.add('cinema-mode');
  window.cyantrans.setOverlayFocusable?.(false).catch?.(() => {});
  scheduleInteractiveRegions();
}

function exitCinemaMode() {
  if (!cinemaMode) return;
  cinemaMode = false;
  try {
    window.cyantrans.reportActivity?.({ active: false }).catch?.(() => {});
  } catch {
    // Best effort.
  }
  cinemaDrag = null;
  el.root.classList.remove('cinema-mode', 'cinema-wake', 'cinema-dragging');
  el.cinemaExit.hidden = true;
  scheduleInteractiveRegions();
  applyPanelLayout();
}

function toggleCinemaMode() {
  if (cinemaMode) exitCinemaMode();
  else enterCinemaMode();
}

function cinemaWakeExit() {
  if (!cinemaMode) return;
  el.cinemaExit.hidden = false;
  el.root.classList.add('cinema-wake');
  if (cinemaWakeTimer) clearTimeout(cinemaWakeTimer);
  cinemaWakeTimer = setTimeout(() => {
    cinemaWakeTimer = null;
    if (!cinemaDrag) {
      el.root.classList.remove('cinema-wake');
      el.cinemaExit.hidden = true;
    }
  }, 1600);
  scheduleInteractiveRegions();
}

function cinemaPosition() {
  const panel = el.panel.getBoundingClientRect();
  return { left: panel.left, top: panel.top, width: panel.width, height: panel.height };
}

el.panelCinema?.addEventListener('click', (event) => {
  event.stopPropagation();
  toggleCinemaMode();
});

el.cinemaExit?.addEventListener('click', (event) => {
  event.stopPropagation();
  exitCinemaMode();
});

// Drag the cinema bar around the screen; snap to the bottom edge.
el.panel.addEventListener('pointerdown', (event) => {
  if (!cinemaMode || event.button !== 0) return;
  event.preventDefault();
  const position = cinemaPosition();
  cinemaDrag = {
    startX: event.clientX,
    startY: event.clientY,
    left: position.left,
    top: position.top,
  };
  el.root.classList.add('cinema-dragging');
  if (cinemaDimTimer) clearTimeout(cinemaDimTimer);
  el.cinemaExit.hidden = true;
});

window.addEventListener('pointermove', (event) => {
  if (!cinemaDrag) return;
  const dx = event.clientX - cinemaDrag.startX;
  const dy = event.clientY - cinemaDrag.startY;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const barWidth = cinemaPosition().width;
  const barHeight = cinemaPosition().height;
  const left = Math.max(0, Math.min(width - barWidth, cinemaDrag.left + dx));
  const top = Math.max(0, Math.min(height - barHeight, cinemaDrag.top + dy));
  el.panel.style.left = `${left}px`;
  el.panel.style.top = `${top}px`;
  el.panel.style.transform = 'none';
  scheduleInteractiveRegions();
});

window.addEventListener('pointerup', () => {
  if (!cinemaDrag) return;
  cinemaDrag = null;
  el.root.classList.remove('cinema-dragging');
  // Snap to the bottom edge with a safe gap for player controls.
  const rect = el.panel.getBoundingClientRect();
  const snapDistance = 48;
  if (rect.bottom >= window.innerHeight - snapDistance) {
    el.panel.style.left = `${rect.left}px`;
    el.panel.style.top = `${window.innerHeight - rect.height - 64}px`;
  }
  el.panel.style.transform = 'none';
  scheduleInteractiveRegions();
  cinemaDimTimer = setTimeout(() => {
    cinemaDimTimer = null;
    el.root.classList.remove('cinema-wake');
  }, 2000);
});

// Wake the exit control when the cursor sweeps near the bottom edge.
window.addEventListener('pointermove', (event) => {
  if (!cinemaMode) return;
  if (event.clientY >= window.innerHeight - 90) cinemaWakeExit();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && cinemaMode) {
    event.preventDefault();
    exitCinemaMode();
  }
});

window.__cinemaToggle = toggleCinemaMode;

function renderReplyCard(result) {
  if (!el.toolReplyCard || !el.toolReplyList || !el.toolReplyTone) return;
  el.toolReplyCard.hidden = false;
  el.toolReplyTone.textContent = result?.tone ? `对方态度：${result.tone}` : '';
  el.toolReplyTone.hidden = !result?.tone;
  el.toolReplyList.replaceChildren();
  const items = Array.isArray(result?.suggestions) ? result.suggestions : [];
  if (!items.length && result?.raw) {
    items.push({ cn: result.raw, foreign: '' });
  }
  items.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'tool-reply-item';
    const number = document.createElement('span');
    number.className = 'tool-reply-index';
    number.textContent = String(index + 1);
    const body = document.createElement('div');
    body.className = 'tool-reply-item-body';
    const cn = document.createElement('p');
    cn.className = 'tool-reply-cn';
    cn.textContent = item.cn || '';
    const foreign = document.createElement('p');
    foreign.className = 'tool-reply-foreign';
    foreign.textContent = item.foreign || '';
    foreign.hidden = !item.foreign;
    const copy = document.createElement('button');
    copy.className = 'tool-reply-copy';
    copy.type = 'button';
    copy.textContent = '复制';
    copy.addEventListener('click', () => {
      // Only the pure reply sentence goes to the clipboard: prefer the
      // foreign-language version, fall back to the Chinese one.
      const text = String(item.foreign || item.cn || '').trim();
      if (!text) return;
      window.cyantrans.copyText(text)
        .then(() => {
          showToast('✨ 已复制回复建议');
          const original = copy.textContent;
          copy.textContent = '✅ 已复制';
          copy.classList.add('is-copied');
          setTimeout(() => {
            copy.textContent = original;
            copy.classList.remove('is-copied');
          }, 2000);
        })
        .catch(() => showToast('复制失败', true));
    });
    body.append(cn, foreign);
    row.append(number, body, copy);
    el.toolReplyList.append(row);
  });
}

async function askReplySuggestions() {
  const source = lastToolResult?.source || el.toolSourceText?.textContent || '';
  if (!source || !el.toolReplyCard) return;
  el.toolReplyCard.hidden = false;
  if (el.toolReplyTone) {
    el.toolReplyTone.hidden = false;
    el.toolReplyTone.textContent = 'Cyan 正在分析对方态度…';
  }
  if (el.toolReplyList) el.toolReplyList.replaceChildren();
  try {
    const result = await window.cyantrans.replySuggestions({ source });
    renderReplyCard(result);
  } catch (error) {
    if (el.toolReplyTone) el.toolReplyTone.textContent = 'Cyan 暂时无法回答，请检查网络或本地组件。';
    showToast(error?.message || '回复建议生成失败。', true);
  }
}

el.toolReply?.addEventListener('click', (event) => {
  event.stopPropagation();
  void askReplySuggestions();
});

let imageTypeToken = 0;
let imageTypeTimer = null;
let imageFoldExpanded = false;

function cancelImageTyping() {
  imageTypeToken += 1;
  if (imageTypeTimer) {
    clearTimeout(imageTypeTimer);
    imageTypeTimer = null;
  }
}

function imagePairsFor(result) {
  const sourceLines = String(result?.source || '').split('\n').map((line) => line.trim()).filter(Boolean);
  const translationLines = String(result?.translation || '').split('\n').map((line) => line.trim()).filter(Boolean);
  const length = Math.max(sourceLines.length, translationLines.length);
  const pairs = [];
  for (let index = 0; index < length; index += 1) {
    pairs.push({ src: sourceLines[index] || '', tr: translationLines[index] || '' });
  }
  return pairs;
}

function buildImagePairBlock(pair, hidden) {
  const block = document.createElement('div');
  block.className = 'img-pair';
  const src = document.createElement('p');
  src.className = 'img-pair-source';
  const tr = document.createElement('p');
  tr.className = 'img-pair-translation';
  block.append(src, tr);
  if (hidden) block.classList.add('is-folded');
  return { block, src, tr, pair };
}

function typeImageLine(node, text, charMs, token) {
  return new Promise((resolve) => {
    if (token !== imageTypeToken) {
      resolve();
      return;
    }
    let index = 0;
    const tick = () => {
      if (token !== imageTypeToken) {
        resolve();
        return;
      }
      index = Math.min(text.length, index + 1);
      node.textContent = text.slice(0, index);
      if (index < text.length) {
        imageTypeTimer = setTimeout(tick, charMs);
      } else {
        resolve();
      }
    };
    tick();
  });
}

async function animateImagePairs(items, token) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const item of items) {
    if (token !== imageTypeToken) return;
    if (item.pair.src) {
      if (reduced) item.src.textContent = item.pair.src;
      else await typeImageLine(item.src, item.pair.src, 8, token);
    }
    if (token !== imageTypeToken) return;
    if (item.pair.tr) {
      if (reduced) item.tr.textContent = item.pair.tr;
      else await typeImageLine(item.tr, item.pair.tr, 12, token);
    }
  }
}

function renderImageAligned(result) {
  if (!el.imgAligned) return;
  cancelImageTyping();
  el.imgAligned.replaceChildren();
  imageFoldExpanded = false;
  const pairs = imagePairsFor(result);
  const items = pairs.map((pair) => buildImagePairBlock(pair, false));
  items.forEach((item, index) => {
    if (index >= 5) item.block.classList.add('is-folded');
    el.imgAligned.append(item.block);
  });
  const foldable = pairs.length > 5;
  if (el.imgExpand) {
    el.imgExpand.hidden = !foldable;
    el.imgExpand.textContent = '展开全部';
  }
  const token = imageTypeToken;
  void animateImagePairs(items, token);
}

function updateImageFold() {
  if (!el.imgExpand) return;
  const folded = el.imgAligned?.querySelectorAll('.img-pair.is-folded') || [];
  const anyFolded = folded.length > 0;
  el.imgExpand.textContent = anyFolded ? '展开全部' : '收起';
}

el.imgExpand?.addEventListener('click', () => {
  const folded = [...(el.imgAligned?.querySelectorAll('.img-pair.is-folded') || [])];
  if (folded.length) {
    folded.forEach((block) => block.classList.remove('is-folded'));
  } else {
    [...(el.imgAligned?.querySelectorAll('.img-pair') || [])].forEach((block, index) => {
      if (index >= 5) block.classList.add('is-folded');
    });
  }
  updateImageFold();
});

el.imgCopyAll?.addEventListener('click', () => {
  const text = (lastToolImageResult?.translation || '').trim();
  if (!text) return;
  window.cyantrans.copyText(text).then(() => showToast('✨ 已复制全部译文')).catch(() => showToast('复制失败', true));
});

el.imgCopySummary?.addEventListener('click', () => {
  const text = el.toolImageSummaryText?.textContent || '';
  if (!text) return;
  window.cyantrans.copyText(text).then(() => showToast('✨ 已复制摘要')).catch(() => showToast('复制失败', true));
});

el.imgExportWord?.addEventListener('click', async () => {
  try {
    const result = await window.cyantrans.exportOcrWord({
      source: lastToolImageResult?.source || '',
      translation: lastToolImageResult?.translation || '',
    });
    if (result?.canceled) return;
    showToast(`已导出 Word 文档：${result?.path || ''}`, false, 3600);
  } catch (error) {
    showToast(error?.message || '导出失败。', true);
  }
});

el.imgRerun?.addEventListener('click', async () => {
  if (toolBusy) return;
  showToolError(el.toolImageError, '');
  setToolBusy(true);
  try {
    const result = await window.cyantrans.reRecognizeImage();
    if (result) renderToolImageResult(result);
  } catch (error) {
    showToolError(el.toolImageError, toolErrorText(error) || '重新识别失败。');
  } finally {
    setToolBusy(false);
  }
});

window.cyantrans.on('openImageTool', () => {
  openToolPanel('image');
});

window.cyantrans.on('cinemaToggle', () => {
  toggleCinemaMode();
});

window.cyantrans.on('overlayReset', () => {
  // A screenshot just finished: drop any stale drag interaction state and
  // republish hit-test regions so clicks/drags work immediately.
  if (typeof panelInteraction !== 'undefined' && panelInteraction) {
    panelInteraction = null;
  }
  if (typeof toolPanelDrag !== 'undefined' && toolPanelDrag) {
    toolPanelDrag.active = false;
  }
  if (typeof cinemaDrag !== 'undefined') cinemaDrag = null;
  if (typeof drag !== 'undefined' && drag) {
    drag.down = false;
    drag.active = false;
  }
  el.panel?.classList.remove('is-panel-dragging', 'is-resizing');
  el.toolPanel?.classList.remove('is-dragging');
  scheduleInteractiveRegions();
});

window.cyantrans.on('sessionModelMissing', (payload) => {
  showModelPrompt(payload?.message || awaitingModelMessage);
});

window.cyantrans.on('consoleVisible', (payload) => {
  el.root.classList.toggle('is-console-open', Boolean(payload?.visible));
  scheduleInteractiveRegions();
});

bootstrap();











