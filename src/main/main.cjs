'use strict';

const {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
} = require('electron');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

// A closed pipe (for example when a terminal launcher exits before the GUI
// process finishes writing) must never take the whole app down with it.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (error) => {
    if (error && error.code === 'EPIPE') return;
    try {
      console.warn(`[青译] process stream error: ${error?.message || error}`);
    } catch {
      // Never throw from an error handler.
    }
  });
}
const path = require('node:path');

const { SettingsStore } = require('./settings-store.cjs');
const { TranslationService } = require('./translation-service.cjs');
const { AudioCaptureController } = require('./audio-capture.cjs');
const { FullscreenDetector } = require('./fullscreen-detector.cjs');
const configSync = require('./config-sync.cjs');
const { LanService } = require('./lan-service.cjs');
const { checkForUpdate, downloadToFile } = require('./update-check.cjs');
const { LANGUAGES } = require('./languages.cjs');
const {
  LOCAL_LANGUAGES,
  LOCAL_WHISPER_MODEL_OPTIONS,
} = require('./local/languages.cjs');
const { ToolsService } = require('./tools-service.cjs');
const { AgentService } = require('./agent/agent-service.cjs');
const { ModelManager } = require('./agent/model-manager.cjs');
const { SelectionService } = require('./selection/selection-service.cjs');
const {
  ensureLocalDirectories,
  resolveLocalDataDir,
} = require('./local/paths.cjs');
const {
  downloadWhisperModel,
  whisperModelStatus,
} = require('./local/whisper-native.cjs');

const ROOT = path.join(__dirname, '..', '..');
const APP_VERSION = require(path.join(ROOT, 'package.json')).version;
const OVERLAY_HTML = path.join(ROOT, 'src', 'renderer', 'overlay', 'overlay.html');
const SETTINGS_HTML = path.join(ROOT, 'src', 'renderer', 'settings', 'settings.html');
const APP_PRELOAD = path.join(ROOT, 'src', 'preload', 'app-preload.cjs');
const SCREENSHOT_HTML = path.join(ROOT, 'src', 'renderer', 'screenshot', 'screenshot.html');
const SCREENSHOT_PRELOAD = path.join(ROOT, 'src', 'preload', 'screenshot-preload.cjs');
const APP_ICON = path.join(ROOT, 'assets', 'cyantrans.png');
const TRAY_ICON = path.join(ROOT, 'assets', 'cyantrans-tray.png');
const SMOKE_STAGE = (process.argv.find((arg) => arg.startsWith('--smoke=')) || '').split('=')[1];
const IS_SMOKE = Boolean(SMOKE_STAGE);

function parseHeadlessArgs(argv) {
  const args = {
    mode: null,
    text: null,
    file: null,
    output: null,
    target: null,
    source: null,
    style: null,
    help: false,
    version: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = String(argv[index]);
    if (arg === '--help' || arg === '-h') {
      args.help = true;
      args.mode = 'help';
    } else if (arg === '--version' || arg === '-v') {
      args.version = true;
      args.mode = 'version';
    } else if (arg === '--text') {
      args.text = String(argv[index + 1] ?? '');
      args.mode = 'text';
      index += 1;
    } else if (arg.startsWith('--text=')) {
      args.text = arg.slice('--text='.length);
      args.mode = 'text';
    } else if (arg === '--file' || arg === '-f') {
      args.file = String(argv[index + 1] ?? '');
      args.mode = 'file';
      index += 1;
    } else if (arg.startsWith('--file=')) {
      args.file = arg.slice('--file='.length);
      args.mode = 'file';
    } else if (arg === '--output' || arg === '--out' || arg === '-o') {
      args.output = String(argv[index + 1] ?? '');
      index += 1;
    } else if (arg.startsWith('--output=')) {
      args.output = arg.slice('--output='.length);
    } else if (arg === '--target') {
      args.target = String(argv[index + 1] ?? '');
      index += 1;
    } else if (arg.startsWith('--target=')) {
      args.target = arg.slice('--target='.length);
    } else if (arg === '--source') {
      args.source = String(argv[index + 1] ?? '');
      index += 1;
    } else if (arg.startsWith('--source=')) {
      args.source = arg.slice('--source='.length);
    } else if (arg === '--style') {
      args.style = String(argv[index + 1] ?? '');
      index += 1;
    } else if (arg.startsWith('--style=')) {
      args.style = arg.slice('--style='.length);
    }
  }
  return args;
}

const HEADLESS_ARGS = parseHeadlessArgs(process.argv);
const IS_HEADLESS = Boolean(HEADLESS_ARGS.mode && !IS_SMOKE);

const HEADLESS_USAGE = [
  '青译 (CyanTrans) 无头命令行模式',
  '',
  `用法: CyanTrans.exe [选项]  版本 ${APP_VERSION}`,
  '',
  '  --text <文本>           直接翻译一段文本并输出到终端',
  '  --file <input.srt>      翻译 SRT 字幕文件',
  '  --output <output.srt>   指定输出文件（默认 input_<target>.srt）',
  '  --target <code>         目标语言代码（如 zh、ja、en）',
  '  --source <code>         原文语言代码（默认自动检测）',
  '  --style <name>          Cyan 翻译风格：literal / natural / anime',
  '  --help, -h              显示帮助',
  '  --version, -v           显示版本',
  '',
  '示例:',
  '  CyanTrans.exe --text "Hello World" --target zh',
  '  CyanTrans.exe --file input.srt --output output_zh.srt',
  '',
].join('\n');

function parseSrtBlocks(content) {
  const normalized = String(content || '').replace(/\r\n/gu, '\n').replace(/\r/gu, '\n').trim();
  if (!normalized) return [];
  return normalized
    .split(/\n\n+/u)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const lines = block.split('\n');
      return {
        index: lines[0] || '',
        timing: lines[1] || '',
        text: lines.slice(2).join('\n').trim(),
      };
    });
}

function formatSrtBlocks(blocks) {
  return blocks
    .map((block) => `${block.index}\n${block.timing}\n${block.text}`)
    .join('\n\n') + '\n';
}

function resolveHeadlessOutput(inputPath, outputPath, target) {
  if (outputPath) return path.resolve(String(outputPath));
  const targetSuffix = target ? `_${String(target).replace(/[^A-Za-z0-9-]/gu, '')}` : '_zh';
  const parsed = path.parse(inputPath);
  return path.join(parsed.dir, `${parsed.name}${targetSuffix}${parsed.ext || '.srt'}`);
}

function safeHeadlessWrite(stream, chunk) {
  try {
    stream.write(chunk);
  } catch {
    // Broken pipe: ignore, the consumer is gone.
  }
}

async function runHeadlessCli(args) {
  if (args.help) {
    safeHeadlessWrite(process.stdout, HEADLESS_USAGE + '\n');
    return 0;
  }
  if (args.version) {
    safeHeadlessWrite(process.stdout, `CyanTrans ${APP_VERSION}\n`);
    return 0;
  }
  if (args.text !== null && args.text !== '') {
    const text = args.text;
    if (!text.trim()) {
      safeHeadlessWrite(process.stderr, '错误：--text 不能为空。\n');
      return 2;
    }
    settingsStore = new SettingsStore({
      userDataDir: app.getPath('userData'),
      safeStorage,
    });
    await settingsStore.initialize();
    const agent = getAgentService();
    try {
      const result = await agent.translate({
        source: text,
        targetLanguage: args.target || 'zh',
        sourceLanguage: args.source || 'auto',
        style: args.style || undefined,
      });
      if (!result?.available || !result.translation) {
        safeHeadlessWrite(process.stderr, `错误：${result?.reason || 'Cyan 暂时无法回答，请检查网络或本地组件。'}\n`);
        return 1;
      }
      process.stdout.write(`${result.translation}\n`);
      return 0;
    } catch (error) {
      safeHeadlessWrite(process.stderr, `错误：${error.message || String(error)}\n`);
      return 1;
    }
  }
  if (args.file) {
    const inputPath = path.resolve(args.file);
    if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile()) {
      safeHeadlessWrite(process.stderr, `错误：找不到字幕文件 ${inputPath}\n`);
      return 2;
    }
    const target = args.target || 'zh';
    const outputPath = resolveHeadlessOutput(inputPath, args.output, target);
    settingsStore = new SettingsStore({
      userDataDir: app.getPath('userData'),
      safeStorage,
    });
    await settingsStore.initialize();
    const agent = getAgentService();
    const content = fs.readFileSync(inputPath, 'utf8');
    const blocks = parseSrtBlocks(content);
    if (!blocks.length) {
      safeHeadlessWrite(process.stderr, '错误：字幕文件没有可翻译的段落。\n');
      return 2;
    }
    safeHeadlessWrite(process.stderr, `正在用 Cyan 翻译 ${blocks.length} 条字幕 → ${target}…\n`);
    let failed = 0;
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      if (!block.text) continue;
      try {
        const result = await agent.translate({
          source: block.text,
          targetLanguage: target,
          sourceLanguage: args.source || 'auto',
          style: args.style || undefined,
        });
        if (!result?.available || !result.translation) {
          failed += 1;
          safeHeadlessWrite(process.stderr, `第 ${index + 1} 条翻译失败：${result?.reason || '未知错误'}\n`);
        } else {
          block.text = result.translation;
        }
      } catch (error) {
        failed += 1;
        safeHeadlessWrite(process.stderr, `第 ${index + 1} 条翻译失败：${error.message || String(error)}\n`);
      }
    }
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, formatSrtBlocks(blocks), 'utf8');
    safeHeadlessWrite(process.stderr, `完成：${blocks.length - failed}/${blocks.length} 条已翻译，输出 ${outputPath}\n`);
    safeHeadlessWrite(process.stdout, outputPath + '\n');
    return failed === blocks.length ? 1 : 0;
  }
  safeHeadlessWrite(process.stdout, HEADLESS_USAGE + '\n');
  return 2;
}


let MAIN_LOG_PATH = null;

function mainLogPath() {
  if (MAIN_LOG_PATH) return MAIN_LOG_PATH;
  try {
    // The install directory can be read-only (Program Files); logs always go
    // to the per-user data directory so crash diagnostics survive.
    MAIN_LOG_PATH = path.join(app.getPath('userData'), 'logs', 'main.log');
  } catch {
    MAIN_LOG_PATH = path.join(ROOT, 'logs', 'main.log');
  }
  return MAIN_LOG_PATH;
}

function writeStartupLog(message) {
  try {
    const logPath = mainLogPath();
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    try {
      if (fs.statSync(logPath).size > 2 * 1024 * 1024) {
        fs.renameSync(logPath, `${logPath}.old`);
      }
    } catch {
      // Missing or locked log file: append anyway.
    }
    const fresh = !fs.existsSync(logPath);
    fs.appendFileSync(
      logPath,
      `${fresh ? '\uFEFF' : ''}${new Date().toISOString()} ${String(message).slice(0, 8000)}\n`,
      'utf8',
    );
  } catch {
    // Logging must never prevent startup.
  }
}

// Mirror renderer/main diagnostics (including child-process stderr) into
// main.log so users can attach one file when reporting a crash.
for (const level of ['error', 'warn']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    try {
      const text = args
        .map((value) => (value instanceof Error ? value.stack || value.message : String(value)))
        .join(' ');
      if (text) writeStartupLog(`[${level}] ${text}`);
    } catch {
      // Never let logging break the original call.
    }
    original(...args);
  };
}
process.on('uncaughtException', (error) => {
  try {
    writeStartupLog(`uncaughtException: ${error?.stack || error}`);
  } catch {
    // Last-resort logging must never throw.
  }
});

process.on('unhandledRejection', (reason) => {
  try {
    writeStartupLog(`unhandledRejection: ${reason?.stack || reason}`);
  } catch {
    // Last-resort logging must never throw.
  }
});

app.setName('青译');
app.setAppUserModelId('com.cyantrans.app');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (process.env.FUYI_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.FUYI_USER_DATA_DIR));
} else if (!IS_SMOKE && !app.isPackaged) {
  // The unpackaged/dev app can run from a path whose AppData profile is not
  // writable (locked-down Windows or a sandbox). Keep local data beside the
  // project so a launch never dies before the error dialog can appear.
  app.setPath('userData', path.join(ROOT, '.user-data'));
} else if (!IS_SMOKE && app.isPackaged) {
  // Packaged app: use an explicit, writable LOCALAPPDATA profile. Letting
  // Electron derive a Chinese app-name path caused the packaged process to
  // exit before any window on some Windows profiles.
  const base = process.env.LOCALAPPDATA || process.env.APPDATA || app.getPath('appData');
  let profile = path.join(base, 'CyanTrans');
  try {
    fs.mkdirSync(profile, { recursive: true });
  } catch (error) {
    // Some locked-down Windows accounts deny LOCALAPPDATA to unsigned apps.
    // Keep the packaged app usable with a per-user temp profile.
    writeStartupLog(`packaged local profile failed: ${error.message}`);
    profile = path.join(app.getPath('temp'), 'CyanTrans');
    try {
      fs.mkdirSync(profile, { recursive: true });
    } catch (tempError) {
      writeStartupLog(`packaged temp profile failed: ${tempError.message}`);
      // Last resort for portable/locked-down installations: keep data next
      // to the executable. This also lets a portable shortcut work without
      // requiring write access to AppData.
      profile = path.join(path.dirname(app.getPath('exe')), 'data');
      try {
        fs.mkdirSync(profile, { recursive: true });
      } catch (portableError) {
        writeStartupLog(`packaged portable profile failed: ${portableError.message}`);
      }
    }
  }
  try {
    app.setPath('userData', profile);
    app.setPath('sessionData', profile);
    app.setPath('cache', path.join(profile, 'Cache'));
    writeStartupLog(`packaged profile=${profile}`);
  } catch (error) {
    writeStartupLog(`packaged setPath failed: ${error.message}`);
  }
} else if (IS_SMOKE) {
  const smokeProfile = path.join(ROOT, '.smoke-profile', SMOKE_STAGE);
  try {
    fs.rmSync(smokeProfile, { recursive: true, force: true });
  } catch {
    // The next Electron run can still use a fresh directory.
  }
  fs.mkdirSync(smokeProfile, { recursive: true });
  app.setPath('userData', smokeProfile);
}

if (!IS_SMOKE && !IS_HEADLESS && process.env.FUYI_ALLOW_MULTI_INSTANCE !== '1' && !app.requestSingleInstanceLock()) {
  writeStartupLog('single instance lock is already held; quitting');
  app.quit();
}

let overlayWindow = null;
let settingsWindow = null;
let settingsWindowMaximized = false;
let settingsSuppressBlurHide = false;
let settingsWindowNormalBounds = null;
let restoringSettingsBounds = false;
let overlayReadyPromise = null;
let settingsReadyPromise = null;
let settingsStore = null;
let translation = null;
let capture = null;
let toolsService = null;
let agentService = null;
let modelManager = null;
let selectionService = null;
let imagePasteAccelerator = null;
let historyStore = null;
let historyError = null;
let tray = null;
let registeredAccelerators = [];
let appQuitting = false;
let lastCaption = null;
let smokeStarted = false;
let overlayMenuOpen = false;
let overlayPointerInteractive = false;
let overlayDragging = false;
let overlayPanelInteracting = false;
let overlayDragState = null;
let overlayInteractiveRegions = null;
let overlayCursorTimer = null;
let overlayIgnoresMouse = false;
let overlayTestCursor = null;
let overlayDragWatchdog = null;
let menuEscapeRegistered = false;
let fullscreenDetector = null;
let overlayFullscreen = false;
let updateState = null;
let updateChecking = false;
let updateDownloading = false;
let pendingUpdatePath = null;
let screenshotWindow = null;
let usageStats = { chars: 0, requests: 0, updatedAt: 0 };
let usageSaveTimer = null;
let lanService = null;
let activityState = null;

const runtime = {
  fatalError: null,
  startTask: null,
  stopRequested: false,
  starting: false,
  suspendTask: null,
  wasActiveBeforeSuspend: false,
  fallback: false,
  fallbackReason: null,
  repairOffered: false,
};

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAlive(win) {
  return Boolean(win && !win.isDestroyed());
}

function sendToWindows(channel, payload) {
  for (const win of [overlayWindow, settingsWindow]) {
    if (isAlive(win) && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function sendToSettings(channel, payload) {
  if (isAlive(settingsWindow) && !settingsWindow.webContents.isDestroyed()) {
    settingsWindow.webContents.send(channel, payload);
  }
}

function getSettingsPublic() {
  return settingsStore.getPublic();
}

function migrateLegacyLog() {
  try {
    const logPath = mainLogPath();
    const legacy = path.join(ROOT, 'logs', 'startup.log');
    if (!fs.existsSync(logPath) && fs.existsSync(legacy)) {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      fs.renameSync(legacy, logPath);
    }
  } catch {
    // Logging is best-effort.
  }
}

function initializeHistoryStore() {
  try {
    // Lazy require keeps the app usable on a runtime whose node:sqlite build is
    // unavailable; only the history feature is disabled in that case.
    const { HistoryStore } = require('./history-store.cjs');
    const historyPath = path.join(app.getPath('userData'), 'cyantrans_history.sqlite3');
    const legacyHistoryPath = path.join(
      app.getPath('userData'),
      'translation-history.sqlite3',
    );
    if (!fs.existsSync(historyPath) && fs.existsSync(legacyHistoryPath)) {
      fs.renameSync(legacyHistoryPath, historyPath);
    }
    historyStore = new HistoryStore({ filePath: historyPath });
    historyError = null;
    console.log('[青译] translation history ready');
  } catch (error) {
    historyStore = null;
    historyError = `翻译历史不可用：${error.message}`;
    console.warn(`[青译] ${historyError}`);
  }
}

function maybeSpeakCaption(entry) {
  if (!entry || !entry.translation || appQuitting) return;
  const current = settingsStore?.getSettings();
  if (!current?.readAloud) return;
  if (entry.engine === 'demo') return;
  // Speaking during system-audio capture would feed the app's own TTS back into
  // the WASAPI loopback. Disable it for that source instead of risking feedback.
  if (entry.audioSource === 'system') return;
  sendToWindows('tts:update', {
    text: entry.translation,
    sourceText: entry.source,
    targetLanguage: entry.targetLanguage,
    engine: entry.engine,
  });
}

function recordHistory(entry) {
  if (!historyStore || !entry || appQuitting) return;
  // Demo phrases are UI fixtures, not translations of the user's audio.
  if (entry.engine === 'demo') return;
  if (settingsStore?.getSettings().historyPaused) return;
  try {
    historyStore.add({
      timestamp: entry.timestamp,
      sourceText: entry.source,
      translationText: entry.translation,
      sourceLanguage: entry.sourceLanguage,
      targetLanguage: entry.targetLanguage,
      audioSource: entry.audioSource,
      engine: entry.engine,
    });
  } catch (error) {
    historyError = `写入翻译历史失败：${error.message}`;
    console.warn(`[青译] ${historyError}`);
  }
}


function getModelManager() {
  if (!modelManager) {
    modelManager = new ModelManager({
      dataDir: path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'CyanTrans', 'models', 'agent'),
      logger: console,
    });
    modelManager.on('progress', (payload) => {
      sendToWindows('agent:model-progress', payload);
    });
  }
  return modelManager;
}

function getAgentService() {
  if (!agentService) {
    const manager = getModelManager();
    const modelStatus = manager.status();
    const fallbackModels = modelStatus.tiers
      .filter((tier) => tier.installed)
      .map((tier) => ({
        path: path.join(manager.dataDir, tier.file),
        label: tier.label,
      }));
    agentService = new AgentService({
      dataDir: path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'CyanTrans'),
      onUsage: recordUsage,
      modelPath: manager.modelPath,
      fallbackModels,
      getSettings: () => settingsStore.getSettings(),
      logger: console,
    });
    agentService.on('status', (status) => {
      sendToWindows('agent:status', status);
      if (status?.slow) {
        sendToWindows('agent:notice', {
          text: 'Cyan 正在准备智能引擎，可先使用普通翻译',
        });
      }
    });
  }
  return agentService;
}

function getToolsService() {
  if (!toolsService) {
    toolsService = new ToolsService({
      getSettings: () => settingsStore.getSettings(),
      getApiKey: () => settingsStore.getApiKey(),
      getAgent: getAgentService,
      dataDir: resolveLocalDataDir(),
      assetsDir: path.join(ROOT, 'assets'),
      logger: console,
    });
  }
  return toolsService;
}

function getSelectionService() {
  if (!selectionService) {
    selectionService = new SelectionService({
      reportActivity: (label, sub) => {
        if (label) setActivity(label, sub);
        else clearActivity();
      },
      dataDir: resolveLocalDataDir(),
      preloadPath: path.join(__dirname, '..', 'preload', 'selection-preload.cjs'),
      htmlPath: path.join(__dirname, '..', 'renderer', 'selection', 'selection.html'),
      getSettings: () => settingsStore.getSettings(),
      getToolsService,
      logger: console,
      isSmoke: IS_SMOKE,
    });
    selectionService.on('error', (payload) => {
      sendToWindows('agent:notice', { text: payload?.message || '划词翻译不可用。' });
    });
    selectionService.on('permission', (payload) => {
      sendToWindows('agent:notice', { text: payload?.detail || '需要辅助功能权限。' });
    });
    selectionService.on('expand', (payload) => {
      if (!isAlive(overlayWindow)) overlayWindow = createOverlayWindow();
      overlayWindow.show();
      overlayWindow.setFocusable(true);
      overlayWindow.focus();
      overlayWindow.webContents.send('tools:open-text', payload);
    });
  }
  return selectionService;
}

function setImagePasteCapture(enabled) {
  if (IS_SMOKE) return { enabled: false };
  if (imagePasteAccelerator) {
    try {
      globalShortcut.unregister(imagePasteAccelerator);
    } catch {
      // Already unregistered.
    }
    imagePasteAccelerator = null;
  }
  if (!enabled) return { enabled: false };
  const accelerator = 'CommandOrControl+V';
  try {
    const registered = globalShortcut.register(accelerator, () => {
      void getToolsService()
        .recognizeClipboardImage()
        .then((result) => sendToWindows('tools:image-result', result))
        .catch((error) =>
          sendToWindows('tools:image-error', {
            code: error.code || 'image_error',
            message: error.message || String(error),
          }),
        );
    });
    if (registered) imagePasteAccelerator = accelerator;
    return { enabled: Boolean(registered) };
  } catch (error) {
    return { enabled: false, error: error.message };
  }
}

function buildPublicState() {
  const status = translation.getStatus();
  const fatal = runtime.fatalError;
  let state = status.state;
  let error = status.error;
  if (fatal && (state === 'idle' || state === 'error')) {
    state = 'error';
    error = fatal;
  }
  return {
    ...status,
    state,
    error,
    capture: capture.getMetrics(),
    clickThrough: settingsStore.getSettings().clickThrough,
    fallback: runtime.fallback,
    fallbackReason: runtime.fallbackReason,
    hasApiKey: settingsStore.getPublic().hasApiKey,
    canStart: state === 'idle' || state === 'error',
    overlayInteraction: {
      menuOpen: overlayMenuOpen,
      pointerInteractive: overlayPointerInteractive,
      dragging: overlayDragging,
      panelInteracting: overlayPanelInteracting,
      regionsReported: Boolean(overlayInteractiveRegions?.orb),
      escapeRegistered: menuEscapeRegistered,
      ignoringMouse: overlayIgnoresMouse,
    },
  };
}

const VC_REDIST_URL = 'https://aka.ms/vs/17/release/vc_redist.x64.exe';

function offerRepairForError(error, message) {
  const remediation = error?.remediation;
  if (remediation === 'whisper_missing') {
    if (runtime.repairOffered) return;
    runtime.repairOffered = true;
    void dialog
      .showMessageBox({
        type: 'warning',
        title: '离线语音组件缺失',
        message: '本地实时字幕暂不可用（缺少离线语音识别组件）',
        detail:
          'Cyan 已切换至轻量级文本模式：文本翻译、划词、截图与图片识别仍可正常使用。\n\n' +
          '如需完整离线字幕，请打开设置，在“Cyan 与语言”面板准备离线语音模型。',
        buttons: ['去下载语音核心', '稍后'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
      .then((result) => {
        if (result.response === 0) {
          void openSettingsWindow().then((win) => {
            if (isAlive(win)) win.webContents.send('agent:open-model-modal');
          });
        }
      })
      .catch(() => {});
    return;
  }
  if (remediation === 'timeout') {
    if (runtime.repairOffered) return;
    runtime.repairOffered = true;
    const hasKey = settingsStore?.getPublic?.().hasApiKey;
    const buttons = hasKey
      ? ['切换到云端备用翻译', '打开设置', '稍后再试']
      : ['打开设置填写 API Key', '稍后再试'];
    void dialog
      .showMessageBox({
        type: 'warning',
        title: '本地引擎无响应',
        message: '本地重型引擎启动超时',
        detail:
          'Cyan 已切换至轻量级备用引擎，文本翻译与图片识别仍可使用。\n\n' +
          (hasKey
            ? '也可以一键切换到云端备用翻译，立即恢复实时字幕。'
            : '填写 API Key 后可一键切换到云端备用翻译。'),
        buttons,
        defaultId: 0,
        cancelId: buttons.length - 1,
        noLink: true,
      })
      .then((result) => {
        if (result.response === 0 && hasKey) {
          void settingsStore.save({ engine: 'openai' }).then(() => {
            broadcastSettings();
            broadcastState();
          });
        } else if (result.response === 0) {
          void openSettingsWindow();
        }
      })
      .catch(() => {});
    return;
  }
  if (runtime.repairOffered) return;
  if (!['vc_redist', 'reinstall', 'repair'].includes(remediation)) return;
  runtime.repairOffered = true;
  const stderr = Array.isArray(error?.details?.stderr) ? error.details.stderr.slice(-3) : [];
  const detail = [String(message || ''), ...stderr].filter(Boolean).join('\n').slice(0, 1200);
  void dialog
    .showMessageBox({
      type: 'error',
      title: '本地引擎启动失败',
      message: 'Cyan 本地引擎未能启动',
      detail:
        `${detail || '本地引擎进程异常退出。'}\n\n` +
        '这通常是因为缺少 Microsoft Visual C++ 运行库（VCRUNTIME140.dll），' +
        '或安装包组件不完整。修复后重新点击“开始翻译”即可。',
      buttons: ['下载并修复运行环境', '稍后'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    })
    .then((result) => {
      if (result.response === 0) void shell.openExternal(VC_REDIST_URL);
    })
    .catch(() => {});
}

const UPDATE_REPO = process.env.CYANTRANS_UPDATE_REPO || 'CyanTrans/CyanTrans';

async function backgroundUpdateCheck() {
  if (updateChecking || IS_SMOKE || IS_HEADLESS) return;
  updateChecking = true;
  try {
    const result = await checkForUpdate({ repo: UPDATE_REPO, currentVersion: APP_VERSION });
    updateState = result;
    if (result.available && result.assetUrl) {
      sendToWindows('update:status', {
        checked: true,
        available: true,
        latest: result.latest,
        url: result.url,
        notes: String(result.notes || '').slice(0, 1200),
      });
      const destination = path.join(
        app.getPath('userData'),
        'updates',
        result.assetName || `CyanTrans-Setup-${result.latest}.exe`,
      );
      try {
        await downloadToFile(result.assetUrl, destination, {
          onProgress: (progress) => sendToWindows('update:progress', progress),
        });
        pendingUpdatePath = destination;
        sendToWindows('update:downloaded', { path: destination, latest: result.latest });
        writeStartupLog(`update downloaded: ${destination}`);
      } catch (error) {
        sendToWindows('update:status', { checked: true, available: true, latest: result.latest, url: result.url, downloadError: error.message });
        writeStartupLog(`update download failed: ${error.message}`);
      }
    } else if (result.error) {
      sendToWindows('update:status', { checked: true, available: false, error: result.error });
    }
  } catch (error) {
    writeStartupLog(`update check failed: ${error.message}`);
  } finally {
    updateChecking = false;
  }
}

function startFullscreenDetector() {
  if (fullscreenDetector || IS_SMOKE || process.platform !== 'win32') return;
  fullscreenDetector = new FullscreenDetector({
    logger: console,
    onChange: (fullscreen) => {
      if (overlayFullscreen === fullscreen) return;
      overlayFullscreen = fullscreen;
      sendToWindows('overlay:fullscreen', { fullscreen });
    },
  });
  if (!fullscreenDetector.start()) {
    fullscreenDetector = null;
  }
}

function stopFullscreenDetector() {
  try {
    fullscreenDetector?.stop();
  } catch {
    // Best-effort process cleanup.
  }
  fullscreenDetector = null;
}

function broadcastState() {
  const state = buildPublicState();
  sendToWindows('state:update', state);
  updateTrayMenu();
  return state;
}

function broadcastSettings() {
  const publicSettings = getSettingsPublic();
  sendToWindows('settings:update', publicSettings);
  updateTrayMenu();
  return publicSettings;
}

function toggleOverlayVisibility() {
  if (!isAlive(overlayWindow)) return;
  if (overlayWindow.isVisible()) {
    overlayWindow.hide();
    void agentService?.release().catch(() => {});
  void lanService?.stop().catch(() => {});
  } else {
    overlayWindow.showInactive();
  }
  updateTrayMenu();
}

async function setPanelHidden(hidden) {
  await settingsStore.save({ panelHidden: Boolean(hidden) });
  if (hidden) void agentService?.release().catch(() => {});
  broadcastSettings();
  broadcastState();
}

async function cycleDisplayModeSetting() {
  const order = ['source', 'both', 'translation'];
  const current = settingsStore.getSettings().displayMode || 'both';
  const next = order[(order.indexOf(current) + 1) % order.length] || 'both';
  await settingsStore.save({ displayMode: next });
  if (translation?.isActive) translation.setDisplayMode(next);
  broadcastSettings();
  broadcastState();
}

function updateTrayMenu() {
  if (!tray) return;
  const settings = settingsStore?.getSettings() || {};
  const active = Boolean(translation?.isActive);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: overlayWindow?.isVisible() ? '隐藏悬浮字幕' : '显示悬浮字幕',
        click: () => toggleOverlayVisibility(),
      },
      {
        label: active ? '停止识别' : '开始识别',
        click: () => {
          const action = active ? stopSession() : startSession();
          void action.catch((error) => {
            sendToWindows('notice:update', {
              message: error.message || '操作失败',
              error: true,
            });
          });
        },
      },
      { type: 'separator' },
      {
        label: '显示字幕面板',
        type: 'checkbox',
        checked: !settings.panelHidden,
        click: (item) => void setPanelHidden(!item.checked),
      },
      {
        label: '字幕面板点击穿透',
        type: 'checkbox',
        checked: Boolean(settings.clickThrough),
        click: () => void toggleClickThrough().catch(() => {}),
      },
      {
        label: '翻译历史',
        click: () => {
          void openSettingsWindow().then(() => {
            setTimeout(() => sendToSettings('history:open', {}), 350);
          });
        },
      },
      { type: 'separator' },
      {
        label: '打开设置',
        click: () => void openSettingsWindow(),
      },
      {
        label: '退出青译',
        click: () => {
          appQuitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function createTray() {
  if (IS_SMOKE || tray) return;
  try {
    const icon = nativeImage.createFromPath(TRAY_ICON).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip('青译 CyanTrans · 实时字幕');
    tray.on('click', () => {
      void openSettingsWindow();
    });
    updateTrayMenu();
  } catch (error) {
    tray = null;
    writeStartupLog(`tray unavailable: ${error.message}`);
  }
}

/**
 * The big transparent window only accepts the mouse when one of its interactive
 * islands is hovered. Cursor polling (below) drives this state, which is more
 * reliable for a non-activating transparent window than forwarded mousemove.
 */
function applyOverlayPointerMode() {
  if (!isAlive(overlayWindow)) return;
  const ignore =
    !overlayMenuOpen &&
    !overlayDragging &&
    !overlayPanelInteracting &&
    !overlayPointerInteractive;
  overlayIgnoresMouse = ignore;
  try {
    if (ignore) overlayWindow.setIgnoreMouseEvents(true, { forward: true });
    else overlayWindow.setIgnoreMouseEvents(false);
  } catch (error) {
    writeStartupLog(`pointer mode update failed: ${error.message}`);
  }
}

function registerMenuEscape() {
  if (menuEscapeRegistered) return;
  try {
    menuEscapeRegistered = globalShortcut.register('Escape', () => {
      if (isAlive(overlayWindow)) overlayWindow.webContents.send('menu:close');
    });
    if (!menuEscapeRegistered) {
      writeStartupLog('Escape shortcut unavailable while menu is open.');
    }
  } catch (error) {
    writeStartupLog(`Escape shortcut error: ${error.message}`);
  }
}

function unregisterMenuEscape() {
  if (!menuEscapeRegistered) return;
  try {
    globalShortcut.unregister('Escape');
  } catch {
    // Shortcut already released.
  }
  menuEscapeRegistered = false;
}

function setOverlayMenuState(open) {
  overlayMenuOpen = Boolean(open);
  if (overlayMenuOpen) registerMenuEscape();
  else unregisterMenuEscape();
  checkOverlayCursor();
}

function sanitizeRegion(region) {
  if (!region || typeof region !== 'object') return null;
  const x = Number(region.x);
  const y = Number(region.y);
  const width = Number(region.width);
  const height = Number(region.height);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (width <= 0 || height <= 0 || width > 4000 || height > 4000) return null;
  return { x, y, width, height, circle: Boolean(region.circle) };
}

function setOverlayInteractiveRegions(regions) {
  if (!regions || typeof regions !== 'object') return;
  const orb = sanitizeRegion(regions.orb);
  const panel = sanitizeRegion(regions.panel);
  const menu = sanitizeRegion(regions.menu);
  const tool = sanitizeRegion(regions.tool);
  const cinema = sanitizeRegion(regions.cinema);
  const cinemaExit = sanitizeRegion(regions.cinemaExit);
  overlayInteractiveRegions = { orb, panel, menu, tool, cinema, cinemaExit };
  checkOverlayCursor();
}

function pointInRegion(x, y, region) {
  if (!region) return false;
  if (region.circle) {
    const cx = region.x + region.width / 2;
    const cy = region.y + region.height / 2;
    return Math.hypot(x - cx, y - cy) <= Math.min(region.width, region.height) / 2;
  }
  return (
    x >= region.x &&
    x <= region.x + region.width &&
    y >= region.y &&
    y <= region.y + region.height
  );
}

/**
 * Windows does not reliably forward hover events to a fully click-through,
 * non-activating window. Poll the cursor against renderer-provided hit regions
 * instead, and only disable click-through while the orb or panel is hovered.
 * The window itself always stays non-activating.
 */
function checkOverlayCursor() {
  if (!isAlive(overlayWindow) || appQuitting) return;

  if (overlayMenuOpen || overlayDragging) {
    if (!overlayPointerInteractive) {
      overlayPointerInteractive = true;
      applyOverlayPointerMode();
    }
    return;
  }

  const contentBounds = overlayWindow.getContentBounds();
  const cursor =
    IS_SMOKE && overlayTestCursor
      ? { x: overlayTestCursor.x, y: overlayTestCursor.y }
      : screen.getCursorScreenPoint();
  const localX = cursor.x - contentBounds.x;
  const localY = cursor.y - contentBounds.y;

  let interactive = false;
  if (overlayInteractiveRegions) {
    interactive =
      pointInRegion(localX, localY, overlayInteractiveRegions.orb) ||
      pointInRegion(localX, localY, overlayInteractiveRegions.menu) ||
      pointInRegion(localX, localY, overlayInteractiveRegions.panel) ||
      pointInRegion(localX, localY, overlayInteractiveRegions.tool) ||
      pointInRegion(localX, localY, overlayInteractiveRegions.cinema) ||
      pointInRegion(localX, localY, overlayInteractiveRegions.cinemaExit);
  } else {
    // Fallback before the renderer has reported its first regions.
    const dx = localX - contentBounds.width / 2;
    const dy = localY - contentBounds.height / 2;
    interactive = Math.hypot(dx, dy) <= 36;
  }

  if (interactive !== overlayPointerInteractive) {
    overlayPointerInteractive = interactive;
    applyOverlayPointerMode();
    if (process.env.FUYI_POINTER_DEBUG === '1') {
      console.log(
        `[青译] pointer-interactive=${interactive} at ${Math.round(localX)},${Math.round(localY)}`,
      );
    }
  }
}

function startOverlayCursorPolling() {
  if (overlayCursorTimer) return;
  // Idle hover detection only needs a low-frequency OS cursor check. All
  // visible motion is CSS transform/opacity; there is no requestAnimationFrame
  // loop running while the orb is idle.
  overlayCursorTimer = setInterval(checkOverlayCursor, 50);
  overlayCursorTimer.unref?.();
}

function stopOverlayCursorPolling() {
  if (overlayCursorTimer) clearInterval(overlayCursorTimer);
  overlayCursorTimer = null;
}

function armOverlayDragWatchdog() {
  if (overlayDragWatchdog) clearTimeout(overlayDragWatchdog);
  overlayDragWatchdog = setTimeout(() => {
    overlayDragWatchdog = null;
    if (!overlayDragging) return;
    writeStartupLog('drag end was not received; releasing drag lock.');
    handleOverlayDrag({ phase: 'end' });
  }, 12000);
  overlayDragWatchdog.unref?.();
}

function clearOverlayDragWatchdog() {
  if (overlayDragWatchdog) clearTimeout(overlayDragWatchdog);
  overlayDragWatchdog = null;
}

function handleOverlayDrag(message) {
  if (!isAlive(overlayWindow) || !message || typeof message.phase !== 'string') return;

  if (message.phase === 'start') {
    overlayDragState = {
      startBounds: overlayWindow.getBounds(),
      cursor: screen.getCursorScreenPoint(),
    };
    overlayDragging = true;
    armOverlayDragWatchdog();
    applyOverlayPointerMode();
    return;
  }

  if (message.phase === 'move' && overlayDragState) {
    const cursor = screen.getCursorScreenPoint();
    const nextX =
      overlayDragState.startBounds.x + (cursor.x - overlayDragState.cursor.x);
    const nextY =
      overlayDragState.startBounds.y + (cursor.y - overlayDragState.cursor.y);
    overlayWindow.setPosition(Math.round(nextX), Math.round(nextY));
    armOverlayDragWatchdog();
    return;
  }

  if (message.phase === 'end') {
    clearOverlayDragWatchdog();
    overlayDragging = false;
    overlayDragState = null;
    if (isAlive(overlayWindow)) {
      const bounds = overlayWindow.getBounds();
      const display = screen.getDisplayMatching(bounds);
      const { workArea } = display;
      // The window is much larger than the orb (it also hosts the menu and
      // subtitle panel), so clamp the visible orb center, not the window box.
      // This lets the orb reach the physical screen edges/corners while the
      // transparent overflow stays click-through.
      const orbRadius = 36;
      const centerX = bounds.x + bounds.width / 2;
      const centerY = bounds.y + bounds.height / 2;
      const clampedX = Math.min(
        Math.max(centerX, workArea.x + orbRadius),
        workArea.x + workArea.width - orbRadius,
      );
      const clampedY = Math.min(
        Math.max(centerY, workArea.y + orbRadius),
        workArea.y + workArea.height - orbRadius,
      );
      const x = clampedX - bounds.width / 2;
      const y = clampedY - bounds.height / 2;
      if (x !== bounds.x || y !== bounds.y) {
        overlayWindow.setPosition(Math.round(x), Math.round(y));
      }
    }
    applyOverlayPointerMode();
  }
}

function installWindowSecurity(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault();
  });
}

function overlayBounds() {
  const display = screen.getPrimaryDisplay();
  const { x, y, width, height } = display.workArea;
  // The overlay is a fixed full-work-area transparent canvas. The orb moves
  // inside it with CSS, while the subtitle panel keeps a fixed screen position.
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function resizeOverlayForLongText() {
  // The overlay now covers the entire work area; long-text modes are handled
  // by the panel's own max-height/scroll CSS, so no window resize is needed.
}
function createOverlayWindow() {
  const bounds = overlayBounds();
  const win = new BrowserWindow({
    ...bounds,
    title: '青译 · 悬浮圆盘',
    icon: APP_ICON,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    roundedCorners: false,
    hasShadow: false,
    movable: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    show: false,
    webPreferences: {
      preload: APP_PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  installWindowSecurity(win);
  win.webContents.on('console-message', (_event, ...args) => {
    const details = args[0];
    const message = details && typeof details === 'object' ? details.message : args[1];
    if (message && process.env.FUYI_POINTER_DEBUG === '1') {
      console.log(`[cyantrans overlay] ${message}`);
    }
  });
  win.loadFile(OVERLAY_HTML);

  overlayReadyPromise = new Promise((resolve) => {
    win.webContents.once('did-finish-load', resolve);
  });

  win.on('resize', () => {
    if (!win.isDestroyed()) win.webContents.send('overlay:resize');
  });

  win.once('ready-to-show', () => {
    win.showInactive();
    win.setFocusable(false);
    applyOverlayPointerMode();
    startOverlayCursorPolling();
    try {
      win.webContents.send('console:visible', { visible: isAlive(settingsWindow) });
    } catch {
      // Renderer may still be loading.
    }
    if (!IS_SMOKE) {
      console.log('[青译] overlay ready', JSON.stringify(win.getBounds()));
    }
  });

  win.on('closed', () => {
    stopOverlayCursorPolling();
    overlayWindow = null;
    overlayReadyPromise = null;
    overlayInteractiveRegions = null;
    overlayMenuOpen = false;
    overlayDragging = false;
    overlayPanelInteracting = false;
    overlayPointerInteractive = false;
    clearOverlayDragWatchdog();
    unregisterMenuEscape();
  });

  return win;
}

function isSettingsWindowMaximized(win) {
  if (!isAlive(win)) return false;
  if (win.isMaximized()) return true;
  const bounds = win.getBounds();
  const { workArea } = screen.getDisplayMatching(bounds);
  return (
    bounds.width >= workArea.width - 2 &&
    bounds.height >= workArea.height - 48
  );
}

function restoreSettingsWindowBounds(win) {
  if (!isAlive(win) || restoringSettingsBounds) return;
  restoringSettingsBounds = true;
  try {
    win.unmaximize();
    win.restore();
    if (settingsWindowNormalBounds) win.setBounds(settingsWindowNormalBounds);
    win.show();
    win.focus();
    settingsWindowMaximized = false;
    win.webContents.send('window:maximized', false);
  } catch {
    // Keep the window usable even if a platform refuses the restore.
  } finally {
    restoringSettingsBounds = false;
  }
}


function createSettingsWindow() {
  if (isAlive(settingsWindow)) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
    settingsWindow.focus();
    return Promise.resolve(settingsWindow);
  }

  const display = screen.getPrimaryDisplay();
  const { width, height } = display.workArea;
  const winWidth = Math.min(820, Math.max(680, Math.round(width * 0.5)));
  const winHeight = Math.min(720, Math.max(620, Math.round(height * 0.7)));
  const win = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minWidth: 360,
    minHeight: 300,
    x: Math.round((width - winWidth) / 2),
    y: Math.round((height - winHeight) / 2),
    title: '青译 CyanTrans Alpha 预览版',
    icon: APP_ICON,
    show: false,
    frame: false,
    transparent: true,
    type: 'normal',
    hasShadow: false,
    roundedCorners: false,
    resizable: false,
    maximizable: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    alwaysOnTop: false,
    skipTaskbar: false,
    webPreferences: {
      preload: APP_PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  settingsWindow = win;
  settingsWindowMaximized = false;
  settingsWindowNormalBounds = win.getBounds();
  win.setMenuBarVisibility(false);
  // The main console is an ordinary desktop window: it must own a taskbar
  // button and appear in Alt+Tab. Only the overlay (floating orb / subtitles)
  // is globally on top and hidden from the taskbar.
  win.setAlwaysOnTop(false);
  win.setSkipTaskbar(false);
  installWindowSecurity(win);
  win.loadFile(SETTINGS_HTML);

  const sendMaximized = (value = settingsWindowMaximized) => {
    settingsWindowMaximized = Boolean(value);
    if (!win.isDestroyed()) win.webContents.send('window:maximized', settingsWindowMaximized);
  };
  win.on('maximize', () => sendMaximized(true));
  win.on('unmaximize', () => {
    if (settingsWindowMaximized) sendMaximized(false);
  });
  win.on('minimize', () => {
    if (!win.isDestroyed()) win.webContents.send('window:minimized', true);
  });
  win.on('restore', () => {
    if (!win.isDestroyed()) win.webContents.send('window:minimized', false);
    // Restoring from the taskbar must not drop the maximized layout when the
    // window was maximized before being minimized.
    sendMaximized(settingsWindowMaximized || isSettingsWindowMaximized(win));
  });
  win.on('resize', () => {
    if (
      !settingsWindowMaximized &&
      !win.isMinimized() &&
      !isSettingsWindowMaximized(win)
    ) {
      const bounds = win.getBounds();
      if (bounds.width >= 500 && bounds.height >= 400) settingsWindowNormalBounds = bounds;
    }
    const maximized = isSettingsWindowMaximized(win);
    if (maximized !== settingsWindowMaximized) sendMaximized(maximized);
  });
  win.webContents.on('did-finish-load', () => sendMaximized(settingsWindowMaximized));

  // The console is a normal desktop window. Losing focus must NOT hide it:
  // hiding on blur removed it from the taskbar/Alt+Tab flow and made the app
  // impossible to bring back by clicking its taskbar button.
  win.on('focus', () => {
    if (!win.isVisible()) win.show();
    if (typeof win.moveTop === 'function') win.moveTop();
  });
  win.on('show', () => {
    if (!win.isFocused()) {
      win.focus();
      if (typeof win.moveTop === 'function') win.moveTop();
    }
  });

  settingsReadyPromise = new Promise((resolve) => {
    win.webContents.once('did-finish-load', resolve);
  });

  win.once('ready-to-show', () => {
    win.show();
    win.focus();
    sendToWindows('console:visible', { visible: true });
    if (!IS_SMOKE) console.log('[青译] settings ready');
  });
  win.on('show', () => sendToWindows('console:visible', { visible: true }));
  win.on('hide', () => sendToWindows('console:visible', { visible: false }));
  win.on('minimize', () => sendToWindows('console:visible', { visible: false }));
  win.on('restore', () => sendToWindows('console:visible', { visible: true }));
  win.on('closed', () => sendToWindows('console:visible', { visible: false }));

  win.on('closed', () => {
    settingsWindow = null;
    settingsWindowMaximized = false;
    settingsWindowNormalBounds = null;
    settingsReadyPromise = null;
  });

  return Promise.resolve(win);
}

async function openSettingsWindow() {
  if (overlayMenuOpen && isAlive(overlayWindow)) {
    overlayWindow.webContents.send('menu:close');
    setOverlayMenuState(false);
  }
  const win = await createSettingsWindow();
  if (settingsReadyPromise) await settingsReadyPromise;
  if (isAlive(win) && !win.isVisible()) {
    win.show();
    win.focus();
  }
  return win;
}

function closeSettingsWindow() {
  if (isAlive(settingsWindow)) settingsWindow.close();
}

async function startSession(options = {}) {
  if (runtime.startTask) return runtime.startTask;

  const requestedSource =
    options && (options.source === 'mic' || options.source === 'system')
      ? options.source
      : null;

  if (translation.isActive) {
    const status = translation.getStatus();
    if (!requestedSource || (status.state === 'live' && status.source === requestedSource)) {
      return buildPublicState();
    }
    await stopSession();
  }

  if (requestedSource) {
    const currentSettings = settingsStore.getSettings();
    if (currentSettings.audioSource !== requestedSource) {
      await settingsStore.save({ audioSource: requestedSource });
      broadcastSettings();
      broadcastState();
    }
  }

  runtime.startTask = (async () => {
    runtime.starting = true;
    runtime.stopRequested = false;
    runtime.fatalError = null;

    // Recover cleanly after a previous provider failure.
    if (translation.state === 'error' || translation.state === 'stopping') {
      await translation.stop().catch(() => {});
    }
    await capture.stop().catch(() => {});

    const current = settingsStore.getSettings();
    // Never decrypt or pass an API key to the local engine.
    const cloudEngine = ['openai', 'deepseek', 'custom'].includes(current.engine);
    const apiKey = cloudEngine ? await settingsStore.getApiKey() : null;
    const localModelStatus = getModelManager().status();
    const hasAnyLocalModel =
      localModelStatus.installed ||
      localModelStatus.tiers?.some((tier) => tier.installed);
    if (!cloudEngine && !hasAnyLocalModel) {
      void openSettingsWindow().then((win) => {
        if (isAlive(win)) win.webContents.send('agent:open-model-modal');
      });
      throw new Error('需要先下载或导入 Cyan 智能体核心组件，才能开始本地翻译。');
    }
    if (!cloudEngine) {
      const whisper = whisperModelStatus(path.join(app.getPath('userData'), 'local-data'));
      if (!whisper.installed || !whisper.native) {
        void openSettingsWindow().then((win) => {
          if (isAlive(win)) win.webContents.send('agent:open-model-modal');
        });
        throw new Error('缺少语音核心（Whisper），请先在设置中下载核心组件。');
      }
    }

    try {
      // A packaged engine that never answers must not leave the UI spinning:
      // fail after 8s and offer a one-click fallback.
      let startTimer = null;
      const localStart = translation.start({
        engine: current.engine,
        apiKey,
        source: current.audioSource,
        targetLanguage: current.targetLanguage,
        localSourceLanguage: current.localSourceLanguage,
        localWhisperModel: current.localWhisperModel,
        displayMode: current.displayMode,
        skipTranslationInSourceMode: current.skipTranslationInSourceMode,
        includeSource: current.translateSource,
        silenceMs: current.silenceMs,
        transcriptionModel: 'gpt-4o-transcribe',
        model: current.cloudModel || undefined,
        baseUrl: current.apiBaseUrl || process.env.OPENAI_BASE_URL || undefined,
        localDataDir: path.join(app.getPath('userData'), 'local-data'),
        pythonPath: process.env.FUYI_PYTHON_PATH || undefined,
        translateText: async (sourceText, target, from) => {
          const result = await getAgentService().translate({
            source: sourceText,
            targetLanguage: target,
            sourceLanguage: from,
            kind: 'asr',
          });
          if (!result?.available || !result.translation) {
            throw new Error('Cyan 智能引擎尚未就绪。请先在设置中下载或导入核心组件。');
          }
          return result.translation;
        },
      });
      if (!cloudEngine) {
        const timeoutMs = 12000;
        const stallTimer = setTimeout(() => {
          sendToWindows('notice:update', {
            message:
              '本地引擎启动较慢，Cyan 正在继续尝试加载…若长时间无响应会自动切换轻量级模式。',
            error: false,
          });
        }, 3000);
        stallTimer.unref?.();
        await Promise.race([
          localStart,
          new Promise((resolve, reject) => {
            startTimer = setTimeout(() => {
              const error = new Error(
                `本地重型引擎启动超时（${Math.round(timeoutMs / 1000)} 秒无响应）。` +
                  '已自动切换至轻量级备用引擎。',
              );
              error.code = 'local_start_timeout';
              error.remediation = 'timeout';
              reject(error);
            }, timeoutMs);
            startTimer.unref?.();
          }),
        ]).finally(() => {
          clearTimeout(stallTimer);
          if (startTimer) clearTimeout(startTimer);
        });
      } else {
        await localStart;
      }

      if (runtime.stopRequested) {
        await translation.stop().catch(() => {});
        return buildPublicState();
      }

      await capture.start({
        source: current.audioSource,
        microphoneId: current.microphoneId,
      });

      runtime.fatalError = null;
      runtime.fallback = false;
      runtime.fallbackReason = null;
      runtime.repairOffered = false;
      broadcastState();
      return buildPublicState();
    } catch (error) {
      const wasAborted = runtime.stopRequested;
      const message = error?.message || String(error);
      await capture.stop().catch(() => {});
      await translation.stop().catch(() => {});
      if (!wasAborted) {
        runtime.fatalError = message;
        const localFailure = !cloudEngine;
        if (localFailure) {
          runtime.fallback = true;
          runtime.fallbackReason = message;
        }
        const fallbackSuffix = localFailure
          ? ' 已自动切换至轻量级备用引擎：文本翻译与图片识别仍可正常使用。'
          : '';
        sendToWindows('notice:update', {
          message: `${message}${fallbackSuffix}`,
          error: true,
          fallback: localFailure,
          remediation: error?.remediation || null,
        });
        offerRepairForError(error, message);
      }
      broadcastState();
      if (!wasAborted) throw new Error(message);
      return buildPublicState();
    } finally {
      runtime.starting = false;
    }
  })();

  try {
    return await runtime.startTask;
  } catch (error) {
    throw error;
  } finally {
    runtime.startTask = null;
  }
}

async function stopSession() {
  runtime.stopRequested = true;
  const inFlight = runtime.startTask;
  if (inFlight) {
    try {
      await inFlight;
    } catch {
      // The start error is already surfaced to the UI.
    }
  }
  await capture.stop().catch(() => {});
  await translation.stop().catch(() => {});
  runtime.stopRequested = false;
  runtime.fatalError = null;
  runtime.fallback = false;
  runtime.fallbackReason = null;
  broadcastState();
  return buildPublicState();
}

async function toggleSession() {
  if (translation.isActive || runtime.startTask) return stopSession();
  return startSession();
}

async function handleCaptureFailure(detail) {
  if (runtime.starting || runtime.stopRequested) return;
  if (!translation.isActive) return;
  runtime.fatalError = detail || '音频捕获已中断。';
  await capture.stop().catch(() => {});
  await translation.stop().catch(() => {});
  sendToWindows('notice:update', { message: runtime.fatalError, error: true });
  broadcastState();
}

function friendlySettingsError(error) {
  const text = String(error?.message || error || '');
  if (/EPERM|EACCES|settings\.json|operation not permitted|permission/iu.test(text)) {
    return '保存失败，请检查软件权限或稍后重试。';
  }
  return text.replace(/^Error invoking remote method '[^']+':\s*/u, '') || '保存失败，请稍后重试。';
}

async function saveSettings(patch) {
  if (!patch || typeof patch !== 'object') {
    throw new Error('无效的设置数据。');
  }
  const previous = settingsStore.getSettings();
  const result = await settingsStore.save(patch);
  const next = settingsStore.getSettings();
  let notice = null;

  if (next.launchAtLogin !== previous.launchAtLogin) {
    applyLoginSetting(next.launchAtLogin);
  }
  if (next.agentPolish !== previous.agentPolish) {
    void getAgentService().setEnabled(next.agentPolish);
  }
  if (next.selectionTranslate !== previous.selectionTranslate) {
    void getSelectionService().setEnabled(next.selectionTranslate);
  }
  applyOverlayPointerMode();
  broadcastSettings();

  if (next.longTextMode !== previous.longTextMode) {
    resizeOverlayForLongText(next.longTextMode);
  }
  const shortcutsChanged =
    next.shortcutToggleSession !== previous.shortcutToggleSession ||
    next.shortcutCycleDisplayMode !== previous.shortcutCycleDisplayMode ||
    next.shortcutTogglePanel !== previous.shortcutTogglePanel;
  if (shortcutsChanged) {
    const failures = registerGlobalShortcuts();
    if (failures.length) {
      notice = `以下全局快捷键注册失败（可能被占用）：${failures.join('、')}`;
    }
  }

  if (translation.isActive) {
    if (next.targetLanguage !== previous.targetLanguage) {
      translation.setTargetLanguage(next.targetLanguage);
    }
    if (next.localSourceLanguage !== previous.localSourceLanguage) {
      translation.setSourceLanguage(next.localSourceLanguage);
    }
    if (next.translateSource !== previous.translateSource) {
      translation.setIncludeSource(next.translateSource);
    }
    if (next.silenceMs !== previous.silenceMs) {
      translation.setSilenceMs(next.silenceMs);
    }
    if (next.displayMode !== previous.displayMode) {
      translation.setDisplayMode(next.displayMode);
    }
    if (
      next.skipTranslationInSourceMode !==
      previous.skipTranslationInSourceMode
    ) {
      translation.setSkipTranslationInSourceMode(
        next.skipTranslationInSourceMode,
      );
    }
    if (next.audioSource !== previous.audioSource || next.engine !== previous.engine) {
      await stopSession();
      notice = '音频来源或翻译引擎已变更，当前会话已停止。再次点击开始即可使用新设置。';
    } else if (
      next.engine === 'local' &&
      next.localWhisperModel !== previous.localWhisperModel
    ) {
      await stopSession();
      notice = 'Cyan 语音核心已变更，当前会话已停止。再次点击开始即可使用新设置。';
    }
  }

  broadcastState();
  return {
    settings: result.settings,
    warning: result.warning,
    notice,
  };
}

function applyLoginSetting(enabled) {
  if (IS_SMOKE) return;
  try {
    const options = { openAtLogin: Boolean(enabled) };
    if (!app.isPackaged) {
      options.path = process.execPath;
      options.args = [ROOT];
    }
    app.setLoginItemSettings(options);
  } catch (error) {
    writeStartupLog(`unable to update login item: ${error.message}`);
  }
}

function setupPowerMonitor() {
  if (IS_SMOKE) return;
  powerMonitor.on('suspend', () => {
    if (!translation.isActive && !runtime.startTask) return;
    runtime.wasActiveBeforeSuspend = true;
    runtime.suspendTask = stopSession().catch(() => {});
  });
  powerMonitor.on('resume', async () => {
    if (!runtime.wasActiveBeforeSuspend) return;
    runtime.wasActiveBeforeSuspend = false;
    if (runtime.suspendTask) {
      await runtime.suspendTask.catch(() => {});
      runtime.suspendTask = null;
    }
    if (translation.isActive) return;
    runtime.fatalError =
      '系统已从休眠恢复，音频与网络连接已重置。请点击重试继续。';
    sendToWindows('notice:update', {
      message: '系统已唤醒，请点击重试继续翻译。',
      error: false,
    });
    broadcastState();
  });
}

async function toggleClickThrough() {
  const current = settingsStore.getSettings();
  const result = await settingsStore.save({ clickThrough: !current.clickThrough });
  applyOverlayPointerMode();
  broadcastSettings();
  broadcastState();
  const enabled = result.settings.clickThrough;
  return {
    settings: result.settings,
    notice: enabled
      ? '字幕面板已设为穿透：面板不拦截鼠标，悬浮圆标仍可点击。按 Ctrl+Shift+X 可恢复。'
      : '字幕面板已恢复鼠标交互。',
  };
}

function createScreenshotWindow() {
  if (isAlive(screenshotWindow)) return screenshotWindow;
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  const win = new BrowserWindow({
    ...display.bounds,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    focusable: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: SCREENSHOT_PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {
    // Not supported on every platform.
  }
  win.loadFile(SCREENSHOT_HTML).catch(() => {});
  win.once('ready-to-show', () => {
    if (!isAlive(win)) return;
    win.show();
    win.focus();
  });
  win.on('closed', () => {
    if (screenshotWindow === win) screenshotWindow = null;
  });
  screenshotWindow = win;
  return win;
}

function restoreOverlayAfterScreenshot() {
  // A full-screen capture overlay can leave the desktop with stale pointer
  // state. Always restore an interactive, clickable floating layer.
  if (isAlive(overlayWindow)) {
    overlayDragging = false;
    overlayDragState = null;
    overlayPanelInteracting = false;
    clearOverlayDragWatchdog();
    try {
      overlayWindow.showInactive();
    } catch {
      // Already visible.
    }
    try {
      overlayWindow.setIgnoreMouseEvents(false);
      overlayIgnoresMouse = false;
    } catch (error) {
      writeStartupLog(`overlay pointer reset failed: ${error.message}`);
    }
    try {
      overlayWindow.setFocusable(false);
      if (typeof overlayWindow.moveTop === 'function') overlayWindow.moveTop();
    } catch {
      // Best effort.
    }
    try {
      overlayWindow.webContents.send('overlay:reset');
    } catch {
      // Renderer may be reloading.
    }
    setImmediate(() => {
      try {
        checkOverlayCursor();
      } catch {
        // Best effort.
      }
    });
  }
  if (isAlive(settingsWindow)) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
    settingsWindow.focus();
  }
}

function closeScreenshotWindow() {
  if (isAlive(screenshotWindow)) {
    // destroy() guarantees the capture overlay cannot linger above the
    // floating orb and swallow every click.
    try {
      screenshotWindow.destroy();
    } catch {
      try {
        screenshotWindow.close();
      } catch {
        // Already gone.
      }
    }
  }
  screenshotWindow = null;
  restoreOverlayAfterScreenshot();
}

async function captureScreenshotRegion(rect) {
  const width = Math.round(Number(rect?.width) || 0);
  const height = Math.round(Number(rect?.height) || 0);
  if (width < 8 || height < 8) return { ok: false, error: '框选区域太小。' };
  const point = { x: Math.round(Number(rect?.x) || 0), y: Math.round(Number(rect?.y) || 0) };
  const display = screen.getDisplayNearestPoint(point);
  const thumbnailSize = {
    width: Math.round(display.size.width * display.scaleFactor),
    height: Math.round(display.size.height * display.scaleFactor),
  };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
  const source = sources.find((item) => String(item.display_id) === String(display.id)) || sources[0];
  if (!source?.thumbnail) return { ok: false, error: '无法捕获屏幕。' };
  const image = source.thumbnail;
  const imageSize = image.getSize();
  const scaleX = imageSize.width / Math.max(1, display.bounds.width);
  const scaleY = imageSize.height / Math.max(1, display.bounds.height);
  const crop = {
    x: Math.max(0, Math.round((point.x - display.bounds.x) * scaleX)),
    y: Math.max(0, Math.round((point.y - display.bounds.y) * scaleY)),
    width: Math.min(imageSize.width, Math.round(width * scaleX)),
    height: Math.min(imageSize.height, Math.round(height * scaleY)),
  };
  const cropped = image.crop(crop);
  const buffer = cropped.toPNG();
  const result = await getToolsService().recognizeImageBuffer(buffer, {
    mime: 'image/png',
    fileName: '截图翻译',
  });
  const anchor = { x: Math.min(point.x + width + 15, display.workArea.x + display.workArea.width - 360), y: Math.min(point.y, display.workArea.y + display.workArea.height - 120) };
  getSelectionService().showResult(result, anchor);
  return { ok: true, source: String(result.source || '').slice(0, 300), translation: String(result.translation || '').slice(0, 300) };
}

function registerGlobalShortcuts() {
  if (IS_SMOKE) return [];
  for (const accelerator of registeredAccelerators) {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
      // Already gone.
    }
  }
  registeredAccelerators = [];
  const settings = settingsStore.getSettings();
  const shortcuts = [
    [
      process.platform === 'darwin' ? 'Cmd+Shift+A' : 'Ctrl+Alt+A',
      () => {
        if (isAlive(screenshotWindow)) return;
        createScreenshotWindow();
      },
    ],
    [
      'Alt+T',
      () => {
        if (!isAlive(overlayWindow)) return;
        overlayWindow.show();
        overlayWindow.setFocusable(true);
        overlayWindow.focus();
        overlayWindow.webContents.send('tools:toggle-text');
      },
    ],
    ['CommandOrControl+Shift+S', () => void openSettingsWindow()],
    ['CommandOrControl+Shift+X', () => void toggleClickThrough().catch(() => {})],
    [
      settings.shortcutToggleSession,
      () =>
        void toggleSession().catch((error) => {
          sendToWindows('notice:update', {
            message: error.message || '快捷键操作失败',
            error: true,
          });
        }),
    ],
    [
      settings.shortcutCycleDisplayMode,
      () => void cycleDisplayModeSetting().catch(() => {}),
    ],
    [
      settings.shortcutTogglePanel,
      () =>
        void setPanelHidden(!settingsStore.getSettings().panelHidden).catch(() => {}),
    ],
  ];
  const failures = [];
  for (const [accelerator, handler] of shortcuts) {
    try {
      if (!globalShortcut.register(accelerator, handler)) {
        failures.push(accelerator);
        writeStartupLog(`global shortcut unavailable: ${accelerator}`);
      } else {
        registeredAccelerators.push(accelerator);
      }
    } catch (error) {
      failures.push(accelerator);
      writeStartupLog(`global shortcut error ${accelerator}: ${error.message}`);
    }
  }
  return failures;
}

function isTrustedAppEvent(event) {
  return (
    (isAlive(overlayWindow) && event.sender === overlayWindow.webContents) ||
    (isAlive(settingsWindow) && event.sender === settingsWindow.webContents) ||
    (isAlive(screenshotWindow) && event.sender === screenshotWindow.webContents)
  );
}

function assertTrustedAppEvent(event) {
  if (!isTrustedAppEvent(event)) throw new Error('Untrusted IPC sender.');
}

function formatSrtTime(ms) {
  const total = Math.max(0, Math.round(Number(ms) || 0));
  const hours = Math.floor(total / 3600000);
  const minutes = Math.floor((total % 3600000) / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

function buildSrtContent(records) {
  const sorted = records
    .slice()
    .sort((a, b) => Number(a.timestamp) - Number(b.timestamp));
  return sorted
    .map((record, index) => {
      const start = Number(record.timestamp) || 0;
      const next = sorted[index + 1];
      let end = next ? Number(next.timestamp) : start + 3000;
      if (end <= start + 400) end = start + 3000;
      const source = String(record.source_text || '').trim();
      const translation = String(record.translation_text || '').trim();
      return `${index + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${source}\n${translation}`;
    })
    .join('\n\n') + '\n';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;');
}

function csvField(value) {
  const text = String(value ?? '');
  if (/[",\n\r]/u.test(text)) return `"${text.replace(/"/gu, '""')}"`;
  return text;
}

function parseReportWords(reportText) {
  const words = [];
  const lines = String(reportText || '').replace(/\r/gu, '').split('\n');
  let current = null;
  for (const line of lines) {
    const numbered = line.match(/^\s*\d+[.、]\s*(?:[*_]{1,2})?\s*(.+?)\s*(?:[*_]{1,2})?\s*$/u);
    if (numbered) {
      const word = numbered[1].replace(/^[*_]+|[*_]+$/gu, '').trim().slice(0, 80);
      if (word) {
        current = { word, notes: [] };
        words.push(current);
      }
      continue;
    }
    const usage = line.match(/^\s*-?\s*用法解释\s*[:：]\s*(.+)$/u);
    if (current && usage) current.notes.push(usage[1].trim());
  }
  return words
    .map((item) => ({ word: item.word, meaning: item.notes.join(' ').slice(0, 200) }))
    .filter((item) => item.meaning);
}

function buildVocabularyCsv(records, reportText) {
  const rows = [['type', 'word', 'meaning']];
  const seen = new Set();
  for (const record of records) {
    const key = String(record.source_text || '').trim().toLocaleLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push(['phrase', record.source_text, record.translation_text]);
  }
  for (const item of parseReportWords(reportText)) {
    rows.push(['word', item.word, item.meaning]);
  }
  const content = rows.map((row) => row.map(csvField).join(',')).join('\r\n');
  return `\uFEFF${content}\r\n`;
}

function parseGlossaryFile(content) {
  const entries = [];
  const seen = new Set();
  const lines = String(content || '').replace(/\r/gu, '').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split(/,|，|\t|->|→/u).map((part) => part.trim()).filter(Boolean);
    if (parts.length < 2) continue;
    const source = parts[0].slice(0, 80);
    const target = parts.slice(1).join(' ').slice(0, 80);
    if (!source || !target) continue;
    const key = source.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ source, target });
    if (entries.length >= 60) break;
  }
  return entries;
}

function mergeGlossary(existing, incoming) {
  const map = new Map();
  for (const entry of Array.isArray(existing) ? existing : []) {
    if (entry?.source) map.set(String(entry.source).toLocaleLowerCase(), { source: String(entry.source), target: String(entry.target || '') });
  }
  for (const entry of incoming) {
    map.set(String(entry.source).toLocaleLowerCase(), entry);
  }
  return [...map.values()].slice(0, 60);
}

function loadUsageStats() {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'usage.json'), 'utf8'));
    usageStats = {
      chars: Math.max(0, Number(parsed.chars) || 0),
      requests: Math.max(0, Number(parsed.requests) || 0),
      updatedAt: Math.max(0, Number(parsed.updatedAt) || 0),
    };
  } catch {
    // First run or unreadable file: start from zero.
  }
}

function recordUsage(payload) {
  if (!payload) return;
  usageStats.chars += Math.max(0, Number(payload.chars) || 0);
  usageStats.requests += Math.max(0, Number(payload.requests) || 1);
  usageStats.updatedAt = Date.now();
  if (usageSaveTimer) clearTimeout(usageSaveTimer);
  usageSaveTimer = setTimeout(() => {
    usageSaveTimer = null;
    try {
      fs.writeFileSync(
        path.join(app.getPath('userData'), 'usage.json'),
        JSON.stringify(usageStats, null, 2),
        'utf8',
      );
    } catch {
      // Usage stats are best effort.
    }
  }, 800);
  sendToWindows('usage:update', { ...usageStats });
}

function buildUsageView() {
  return { ...usageStats };
}

function computeRms(buffer) {
  if (!buffer || !buffer.length) return 0;
  let sum = 0;
  const samples = Math.min(buffer.length >> 1, 4096);
  for (let index = 0; index < samples; index += 1) {
    const value = buffer.readInt16LE(index * 2) / 32768;
    sum += value * value;
  }
  return Math.sqrt(sum / Math.max(1, samples));
}

async function startLanService() {
  if (!lanService) {
    lanService = new LanService({ logger: console });
    lanService.on('audio', (buffer) => {
      if (!translation || appQuitting) return;
      const rms = computeRms(buffer);
      if (translation.state !== 'live' && translation.state !== 'connecting') {
        void startSession().catch(() => {});
      }
      translation.handleAudio(buffer, rms, 100);
    });
    lanService.on('clients', (count) => sendToWindows('lan:clients', { clients: count }));
  }
  return lanService.start(Number(process.env.CYANTRANS_LAN_PORT) || 8899);
}

function setActivity(label, sub) {
  activityState = { label: String(label || ''), sub: String(sub || '') };
  sendToWindows('activity:update', { active: true, ...activityState });
}

function clearActivity() {
  if (!activityState) return;
  activityState = null;
  sendToWindows('activity:update', { active: false });
}

function sessionErrorPayload(error) {
  const raw = String(error?.message || error || '');
  const cleaned = raw
    .replace(/^Error invoking remote method '[^']+':\s*/u, '')
    .replace(/^Error:\s*/u, '')
    .replace(/\r?\n\s*at\s+[\s\S]*$/u, '')
    .trim();
  const modelMissing = /核心组件|模型|whisper|语音核心|尚未下载/iu.test(cleaned);
  return {
    ok: false,
    code: modelMissing ? 'MODEL_MISSING' : 'SESSION_START_FAILED',
    message: modelMissing
      ? '请先下载核心组件，下载完成后即可开始翻译。'
      : cleaned || '暂时无法开始翻译，请稍后重试。',
  };
}

function registerIpc() {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (event, ...args) => {
      assertTrustedAppEvent(event);
      return fn(...args);
    });
  };

  handle('app:bootstrap', () => ({
    platform: process.platform,
    update: updateState
      ? {
          checked: true,
          available: Boolean(updateState.available),
          latest: updateState.latest,
          url: updateState.url,
          notes: String(updateState.notes || '').slice(0, 1200),
          assetUrl: updateState.assetUrl || '',
          error: updateState.error || '',
        }
      : null,
    pendingUpdatePath: pendingUpdatePath || null,
    versions: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
    },
    settings: getSettingsPublic(),
    languages: LANGUAGES,
    localLanguages: LOCAL_LANGUAGES,
    localWhisperModels: LOCAL_WHISPER_MODEL_OPTIONS,
    state: buildPublicState(),
    caption: lastCaption,
    overlayPosition: isAlive(overlayWindow) ? overlayWindow.getBounds() : null,
    pointerDebug: process.env.FUYI_POINTER_DEBUG === '1',
    windowMaximized: isAlive(settingsWindow) ? settingsWindowMaximized : false,
    windowMinimized: isAlive(settingsWindow) ? settingsWindow.isMinimized() : false,
    historyAvailable: Boolean(historyStore),
    historyError,
    agentStatus: getAgentService().getStatus(),
    agentModel: getModelManager().status(),
    usage: buildUsageView(),
  }));

  handle('agent:release', async () => {
    if (!agentService) return { released: false };
    const released = await agentService.release();
    return { released };
  });

  handle('models:preflight', () => {
    const agent = getModelManager().status();
    const agentOk = Boolean(agent.installed || agent.tiers?.some((tier) => tier.installed));
    const whisper = whisperModelStatus(path.join(app.getPath('userData'), 'local-data'));
    const whisperOk = Boolean(whisper.installed && whisper.native);
    return {
      ok: agentOk && whisperOk,
      agent: { ok: agentOk, installed: Boolean(agent.installed) },
      whisper: { ok: whisperOk, installed: whisper.installed, native: whisper.native },
      message: !agentOk
        ? '请先在设置中下载 Cyan 核心组件，才能开启实时字幕。'
        : '请先在设置中下载语音核心（Whisper），才能开启实时字幕。',
    };
  });

  handle('whisper:status', () =>
    whisperModelStatus(path.join(app.getPath('userData'), 'local-data')),
  );

  handle('whisper:download', async () => {
    const dataDir = path.join(app.getPath('userData'), 'local-data');
    let lastSent = 0;
    const result = await downloadWhisperModel({
      dataDir,
      onProgress: ({ received, total }) => {
        const now = Date.now();
        if (now - lastSent < 250) return;
        lastSent = now;
        const percent = total ? Math.round((received / total) * 100) : null;
        sendToWindows('whisper:progress', { received, total, percent });
      },
    });
    sendToWindows('whisper:progress', { done: true, path: result.path });
    return { ...result, status: whisperModelStatus(dataDir) };
  });

  handle('app:open-external', async (url) => {
    const value = String(url || '');
    if (!/^https:\/\/(github\.com|aka\.ms|hf-mirror\.com|huggingface\.co|modelscope\.cn)\//u.test(value)) {
      throw new Error('不支持的链接。');
    }
    await shell.openExternal(value);
    return true;
  });

  handle('env:open-repair', () => {
    void shell.openExternal(VC_REDIST_URL);
    return true;
  });

  handle('activity:report', (payload) => {
    if (payload?.active) setActivity(payload.label, payload.sub);
    else clearActivity();
    return true;
  });

  handle('overlay:open-tool', (payload) => {
    const mode = payload?.mode === 'image' ? 'image' : 'text';
    if (!isAlive(overlayWindow)) overlayWindow = createOverlayWindow();
    overlayWindow.show();
    overlayWindow.setFocusable(true);
    overlayWindow.focus();
    overlayWindow.webContents.send(mode === 'image' ? 'tools:open-image' : 'tools:open-text', {});
    return true;
  });

  handle('screenshot:trigger', () => {
    createScreenshotWindow();
    return true;
  });

  handle('cinema:toggle', () => {
    if (!isAlive(overlayWindow)) return false;
    overlayWindow.webContents.send('cinema:toggle');
    return true;
  });

  handle('lan:status', async () => (lanService ? lanService.status() : { running: false, url: '', ip: '', port: 0, clients: 0, qr: null }));
  handle('lan:start', async () => startLanService());
  handle('lan:stop', async () => (lanService ? lanService.stop() : { running: false }));

  handle('usage:get', () => buildUsageView());

  handle('share:save-image', async (payload) => {
    const dataUrl = String(payload?.dataUrl || '');
    if (!/^data:image\/png;base64,/iu.test(dataUrl)) throw new Error('分享卡片数据无效。');
    const image = nativeImage.createFromDataURL(dataUrl);
    if (image.isEmpty()) throw new Error('分享卡片生成失败。');
    const fileName = `cyantrans-share-${Date.now()}.png`;
    let filePath = path.join(app.getPath('downloads'), fileName);
    try {
      fs.writeFileSync(filePath, image.toPNG());
    } catch {
      filePath = path.join(app.getPath('temp'), fileName);
      fs.writeFileSync(filePath, image.toPNG());
    }
    let copied = false;
    try {
      clipboard.writeImage(image);
      copied = true;
    } catch {
      copied = false;
    }
    return { path: filePath, copied };
  });

  handle('memory:usage', () => {
    const agent = agentService?.getStatus() || null;
    return {
      process: {
        rss: process.memoryUsage().rss,
        heapUsed: process.memoryUsage().heapUsed,
      },
      agent,
    };
  });

  handle('app:get-state', () => buildPublicState());
  handle('overlay:debug', () => {
    if (process.env.FUYI_SELECTION_DEBUG !== '1') return null;
    const display = screen.getPrimaryDisplay();
    return {
      cursor: screen.getCursorScreenPoint(),
      overlay: isAlive(overlayWindow) ? overlayWindow.getBounds() : null,
      display: { bounds: display.bounds, scaleFactor: display.scaleFactor },
    };
  });

  handle('selection:debug-status', () => {
    if (process.env.FUYI_SELECTION_DEBUG !== '1') return null;
    return getSelectionService().getStatus();
  });

  handle('selection:debug-show', (text) => {
    if (process.env.FUYI_SELECTION_DEBUG !== '1') return false;
    const point = screen.getCursorScreenPoint();
    getSelectionService().showForText(String(text || 'Hello from the selection bubble.'), point);
    return true;
  });

  handle('agent:model-status', () => getModelManager().status());
  handle('agent:model-set-tier', (payload) => {
    const status = getModelManager().setTier(payload?.tier);
    agentService = null;
    return status;
  });
  handle('agent:download-model', async (payload) => {
    getModelManager().cancel();
    const result = await getModelManager().download(payload?.tier);
    agentService = null;
    return { ...getModelManager().status(), result };
  });
  handle('agent:cancel-model-download', () => getModelManager().cancel());
  handle('agent:import-model', async (payload) => {
    const tier = payload?.tier;
    settingsSuppressBlurHide = true;
    let picked;
    try {
      picked = await dialog.showOpenDialog(settingsWindow || overlayWindow, {
        title: '导入 Cyan 智能体核心组件',
        properties: ['openFile'],
        filters: [
          { name: 'Cyan 核心组件', extensions: ['gguf'] },
          { name: '未改名下载文件 (.part)', extensions: ['part'] },
        ],
      });
    } finally {
      setTimeout(() => {
        settingsSuppressBlurHide = false;
      }, 350);
    }
    if (picked.canceled || !picked.filePaths?.[0]) return { canceled: true };
    const result = await getModelManager().importFile(picked.filePaths[0], tier);
    agentService = null;
    return result;
  });
  handle('agent:warm', async () => {
    const model = getModelManager().status();
    const hasAnyModel = model.installed || model.tiers?.some((tier) => tier.installed);
    if (!hasAnyModel) {
      throw new Error(`请先下载或导入 ${model.label}。`);
    }
    const agent = getAgentService();
    const warmed = await agent.warm();
    if (!warmed) throw new Error('Cyan 智能引擎加载失败，请重试或重新导入核心组件。');
    return { model: getModelManager().status(), agent: agent.getStatus() };
  });
  handle('agent:open-model-settings', async () => {
    const win = await openSettingsWindow();
    if (isAlive(win)) win.webContents.send('agent:open-model-modal');
    return true;
  });
  handle('agent:open-model-page', (payload) => {
    const tier = getModelManager().getTier(payload?.tier);
    return shell.openExternal(tier.page);
  });

  handle('settings:get', () => getSettingsPublic());
  handle('settings:save', async (patch) => {
    try {
      return await saveSettings(patch);
    } catch (error) {
      console.warn(`[青译] settings:save failed: ${error.message}`);
      throw new Error(friendlySettingsError(error));
    }
  });
  handle('settings:export-config', async () => {
    try {
      const blob = configSync.buildConfigBlob(settingsStore.getSettings(), APP_VERSION);
      const parent = isAlive(settingsWindow) ? settingsWindow : null;
      const stamp = new Date().toISOString().slice(0, 10);
      const result = await dialog.showSaveDialog(parent, {
        title: '导出青译配置',
        defaultPath: `cyantrans-config-${stamp}.json`,
        filters: [{ name: 'JSON 配置文件', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      fs.writeFileSync(result.filePath, JSON.stringify(blob, null, 2), 'utf8');
      return { canceled: false, path: result.filePath };
    } catch (error) {
      throw new Error(`导出配置失败：${error.message}`);
    }
  });

  handle('settings:import-config', async () => {
    try {
      const parent = isAlive(settingsWindow) ? settingsWindow : null;
      const result = await dialog.showOpenDialog(parent, {
        title: '导入青译配置',
        properties: ['openFile'],
        filters: [{ name: 'JSON 配置文件', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePaths?.length) return { canceled: true };
      const blob = configSync.parseConfigBlob(fs.readFileSync(result.filePaths[0], 'utf8'));
      const saved = await saveSettings(blob.settings);
      broadcastSettings();
      return { canceled: false, path: result.filePaths[0], settings: saved.settings };
    } catch (error) {
      throw new Error(`导入配置失败：${error.message}`);
    }
  });

  handle('settings:webdav-upload', async () => {
    try {
      const current = settingsStore.getSettings();
      const pass = (await settingsStore.getWebdavPass()) || '';
      const blob = configSync.buildConfigBlob(current, APP_VERSION);
      await configSync.webdavUpload({
        url: current.webdavUrl,
        user: current.webdavUser,
        pass,
        payload: blob,
      });
      return { ok: true };
    } catch (error) {
      throw new Error(`WebDAV 上传失败：${error.message}`);
    }
  });

  handle('settings:webdav-download', async () => {
    try {
      const current = settingsStore.getSettings();
      const pass = (await settingsStore.getWebdavPass()) || '';
      const blob = await configSync.webdavDownload({
        url: current.webdavUrl,
        user: current.webdavUser,
        pass,
      });
      const saved = await saveSettings(blob.settings);
      broadcastSettings();
      return { ok: true, settings: saved.settings };
    } catch (error) {
      throw new Error(`WebDAV 下载失败：${error.message}`);
    }
  });

  handle('update:check', async () => {
    const result = await checkForUpdate({ repo: UPDATE_REPO, currentVersion: APP_VERSION });
    updateState = result;
    return {
      checked: true,
      available: result.available,
      latest: result.latest,
      url: result.url,
      notes: String(result.notes || '').slice(0, 1200),
      assetUrl: result.assetUrl,
      error: result.error,
    };
  });

  handle('update:download', async () => {
    if (updateDownloading) return { busy: true };
    if (!updateState?.assetUrl) throw new Error('没有可下载的更新。');
    updateDownloading = true;
    try {
      const destination = path.join(
        app.getPath('userData'),
        'updates',
        updateState.assetName || `CyanTrans-Setup-${updateState.latest}.exe`,
      );
      await downloadToFile(updateState.assetUrl, destination, {
        onProgress: (progress) => sendToWindows('update:progress', progress),
      });
      pendingUpdatePath = destination;
      sendToWindows('update:downloaded', { path: destination, latest: updateState.latest });
      return { path: destination };
    } finally {
      updateDownloading = false;
    }
  });

  handle('update:install', async (payload) => {
    const installer = String(payload?.path || pendingUpdatePath || '');
    if (!installer || !fs.existsSync(installer)) throw new Error('找不到更新安装包。');
    try {
      const child = spawn(installer, [], { detached: true, stdio: 'ignore', windowsHide: false });
      child.stdin?.on('error', (error) => {
        if (error?.code !== 'EPIPE') writeStartupLog(`installer stdin error: ${error?.message}`);
      });
      child.stdout?.on('error', (error) => {
        if (error?.code !== 'EPIPE') writeStartupLog(`installer stdout error: ${error?.message}`);
      });
      child.on('error', (error) => writeStartupLog(`installer spawn error: ${error?.message}`));
      child.unref();
    } catch (error) {
      throw new Error(`无法启动安装程序：${error.message}`);
    }
    setTimeout(() => {
      appQuitting = true;
      app.quit();
    }, 600);
    return { ok: true };
  });

  handle('update:open-release', async (payload) => {
    const releaseUrl = String(payload?.url || updateState?.url || '');
    if (!/^https:\/\//iu.test(releaseUrl)) throw new Error('发布地址无效。');
    await shell.openExternal(releaseUrl);
    return { ok: true };
  });

  handle('settings:webdav-clear', async () => {
    await settingsStore.save({ clearWebdavPass: true });
    return { ok: true };
  });

  handle('settings:reset', async () => {
    // A reset must not leave a previously-started cloud session running.
    if (translation?.isActive) await stopSession().catch(() => {});
    const result = await settingsStore.reset();
    broadcastSettings();
    broadcastState();
    return result;
  });
  handle('session:start', async (options) => {
    try {
      const state = await startSession(options);
      return { ok: true, state };
    } catch (error) {
      writeStartupLog(`session:start failed: ${error?.message || error}`);
      return sessionErrorPayload(error);
    }
  });
  handle('session:stop', () => stopSession());
  handle('session:toggle', async () => {
    try {
      const state = await toggleSession();
      return { ok: true, state };
    } catch (error) {
      writeStartupLog(`session:toggle failed: ${error?.message || error}`);
      const payload = sessionErrorPayload(error);
      if (payload.code === 'MODEL_MISSING') {
        sendToWindows('session:model-missing', payload);
      }
      return payload;
    }
  });
  handle('window:open-settings', () => openSettingsWindow().then(() => true));
  handle('window:close-settings', () => {
    closeSettingsWindow();
    return true;
  });
  handle('window:minimize-settings', () => {
    if (isAlive(settingsWindow)) settingsWindow.minimize();
    return true;
  });
  handle('window:toggle-maximize-settings', () => {
    if (!isAlive(settingsWindow)) return false;
    const currentlyMaximized =
      settingsWindowMaximized ||
      settingsWindow.isMaximized() ||
      isSettingsWindowMaximized(settingsWindow);
    if (currentlyMaximized) {
      settingsWindowMaximized = false;
      restoreSettingsWindowBounds(settingsWindow);
    } else {
      const normal = settingsWindow.getBounds();
      settingsWindowNormalBounds = normal;
      const { workArea } = screen.getDisplayMatching(normal);
      settingsWindowMaximized = true;
      settingsWindow.unmaximize();
      settingsWindow.setBounds(workArea);
      settingsWindow.show();
      settingsWindow.webContents.send('window:maximized', true);
    }
    return settingsWindowMaximized;
  });
  handle('overlay:set-long-text', (event, mode) => {
    if (!isTrustedAppEvent(event)) return false;
    resizeOverlayForLongText(mode === 'scroll' ? 'scroll' : 'expand');
    return true;
  });
  handle('app:quit', () => {
    appQuitting = true;
    if (imagePasteAccelerator) {
      try { globalShortcut.unregister(imagePasteAccelerator); } catch {}
      imagePasteAccelerator = null;
    }
    setImmediate(() => app.quit());
    return true;
  });
  handle('audio:list-microphones', () => capture.listDevices());
  handle('overlay:toggle-click-through', () => toggleClickThrough());
  handle('history:list', (filters) => {
    if (!historyStore) throw new Error(historyError || '翻译历史不可用。');
    return historyStore.list(filters || {});
  });

  handle('history:weekly-report', async () => {
    if (!historyStore) throw new Error(historyError || '翻译历史不可用。');
    const records = historyStore.list({ limit: 1000 });
    if (!records.length) {
      return { report: '过去 7 天还没有翻译记录，先去翻几句吧。', count: 0, available: false };
    }
    const seen = new Set();
    const lines = [];
    for (const record of records) {
      const key = String(record.source_text || '').trim().toLocaleLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      lines.push(`原文：${record.source_text}\n译文：${record.translation_text}`);
      if (lines.join('\n').length > 8000) break;
    }
    const result = await getAgentService().report({ historyText: lines.join('\n\n') });
    if (!result?.available || !result.report) {
      throw new Error('Cyan 暂时无法回答，请检查网络或本地组件。');
    }
    return { report: result.report, count: seen.size, available: true };
  });

  handle('history:export-srt', async (filters) => {
    if (!historyStore) throw new Error(historyError || '翻译历史不可用。');
    const records = historyStore.list({ ...(filters || {}), limit: 1000 });
    if (!records.length) return { canceled: false, count: 0, path: null };
    const parent = isAlive(settingsWindow) ? settingsWindow : null;
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await dialog.showSaveDialog(parent, {
      title: '导出双语字幕',
      defaultPath: `cyantrans-subtitles-${stamp}.srt`,
      filters: [{ name: 'SRT 字幕文件', extensions: ['srt'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    fs.writeFileSync(result.filePath, buildSrtContent(records), 'utf8');
    return { canceled: false, path: result.filePath, count: records.length };
  });

  handle('history:export-vocabulary', async (payload) => {
    if (!historyStore) throw new Error(historyError || '翻译历史不可用。');
    const records = historyStore.list({ limit: 1000 });
    const content = buildVocabularyCsv(records, payload?.report || '');
    const parent = isAlive(settingsWindow) ? settingsWindow : null;
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await dialog.showSaveDialog(parent, {
      title: '导出词汇表（CSV / Anki）',
      defaultPath: `cyantrans-vocabulary-${stamp}.csv`,
      filters: [{ name: 'CSV（可导入 Anki）', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    fs.writeFileSync(result.filePath, content, 'utf8');
    return { canceled: false, path: result.filePath, count: records.length };
  });

  handle('settings:import-glossary', async () => {
    const parent = isAlive(settingsWindow) ? settingsWindow : null;
    const result = await dialog.showOpenDialog(parent, {
      title: '导入术语表',
      properties: ['openFile'],
      filters: [{ name: '术语表 CSV / TXT', extensions: ['csv', 'txt'] }],
    });
    if (result.canceled || !result.filePaths?.length) return { canceled: true };
    const content = fs.readFileSync(result.filePaths[0], 'utf8');
    const incoming = parseGlossaryFile(content);
    if (!incoming.length) throw new Error('术语表没有解析出有效条目（格式：apple,苹果公司）。');
    const merged = mergeGlossary(settingsStore.getSettings().glossary, incoming);
    const saved = await saveSettings({ glossary: merged });
    try {
      fs.writeFileSync(
        path.join(app.getPath('userData'), 'glossary.json'),
        JSON.stringify({ app: 'CyanTrans', format: 1, exportedAt: new Date().toISOString(), glossary: merged }, null, 2),
        'utf8',
      );
    } catch {
      // glossary.json is a convenience mirror; settings.json stays canonical.
    }
    broadcastSettings();
    return { canceled: false, path: result.filePaths[0], count: incoming.length, settings: saved.settings };
  });
  handle('history:copy', (text) => {
    clipboard.writeText(String(text || '').slice(0, 200000));
    return true;
  });
  handle('history:translate', async (id) => {
    if (!historyStore) throw new Error(historyError || '翻译历史不可用。');
    const record = historyStore.get(id);
    if (!record) throw new Error('历史记录不存在。');
    if (record.translation_text) return record;
    if (!record.source_text) throw new Error('这条记录没有原文。');
    if (!record.source_language || record.source_language === 'auto') {
      throw new Error('这条记录缺少源语言，无法手动翻译。');
    }
    const result = await getAgentService().translate({
      source: record.source_text,
      sourceLanguage: record.source_language,
      targetLanguage: record.target_language,
      kind: 'history',
    });
    if (!result?.available) {
      throw new Error('Cyan 智能引擎尚未就绪。请先在设置中下载或导入核心组件。');
    }
    const text = String(result?.text || '').trim();
    if (!text) throw new Error('本地翻译没有返回文本。');
    return historyStore.setTranslation(record.id, text);
  });


  // Local/offline pack management. Inputs are validated inside the service and
  // only fixed worker commands are issued; the renderer can never send a path
  // or a shell command.
  handle('overlay:set-focusable', (payload) => {
    if (!isAlive(overlayWindow)) return false;
    const focusable = Boolean(payload?.focusable);
    overlayWindow.setFocusable(focusable);
    if (focusable) {
      // The text/image tool is a normal foreground surface while it is open;
      // only the idle floating orb and subtitle panel stay globally on top.
      overlayWindow.setAlwaysOnTop(false);
      overlayWindow.show();
      overlayWindow.focus();
    } else {
      overlayWindow.setAlwaysOnTop(true, 'screen-saver');
      overlayWindow.blur();
    }
    return true;
  });
  handle('tools:ocr-status', () => getToolsService().ocrStatus());
  handle('tools:re-recognize', async () => {
    try {
      return await getToolsService().reRecognizeImage();
    } catch (error) {
      throw new Error(error?.message || '重新识别失败。');
    }
  });

  handle('tools:export-ocr-word', async (payload) => {
    const source = String(payload?.source || '');
    const translation = String(payload?.translation || '');
    if (!source && !translation) throw new Error('没有可导出的内容。');
    const parent = isAlive(settingsWindow) ? settingsWindow : null;
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await dialog.showSaveDialog(parent, {
      title: '导出为 Word 文档',
      defaultPath: `cyantrans-ocr-${stamp}.doc`,
      filters: [{ name: 'Word 文档', extensions: ['doc'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const paragraphs = String(source)
      .split(/\n+/u)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => `<p style="color:#444;font-size:10.5pt;">${escapeHtml(line)}</p>`)
      .join('');
    const translated = String(translation)
      .split(/\n+/u)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => `<p style="font-weight:600;">${escapeHtml(line)}</p>`)
      .join('');
    const html = [
      '<html><head><meta charset="utf-8"><title>青译 OCR</title></head><body style="font-family:Calibri,Arial,sans-serif;">',
      '<h2>OCR 原文</h2>' + paragraphs,
      '<h2>Cyan 翻译</h2>' + translated,
      '</body></html>',
    ].join('');
    fs.writeFileSync(result.filePath, '\uFEFF' + html, 'utf8');
    return { canceled: false, path: result.filePath };
  });

  handle('tools:reply', async (payload) => {
    try {
      return await getToolsService().replyText(payload);
    } catch (error) {
      console.error('[青译] tools:reply failed', error);
      throw error;
    }
  });

  handle('tools:chat', async (payload) => {
    try {
      return await getToolsService().chatText(payload);
    } catch (error) {
      console.error('[青译] tools:chat failed', error);
      throw error;
    }
  });

  handle('tools:explain-text', async (payload) => {
    try {
      return await getToolsService().explainText(payload);
    } catch (error) {
      console.error('[青译] tools:explain-text failed', error);
      throw error;
    }
  });
  handle('tools:translate-text', async (payload) => {
    try {
      const requestId =
        typeof payload?.requestId === 'string' ? payload.requestId.slice(0, 120) : '';
      const onToken = requestId
        ? (text, meta = {}) => {
            sendToWindows('tools:translate-stream', {
              requestId,
              text: String(text || ''),
              reset: Boolean(meta?.reset),
            });
          }
        : undefined;
      const result = await getToolsService().translateText(payload?.text ?? payload, {
        onToken,
      });
      if (result?.agent?.fallbackUsed) {
        writeStartupLog(
          `[tools] fallback model used: ${result.agent.modelLabel || 'unknown'} ` +
            `for ${result.sourceLanguage || 'auto'} -> ${result.targetLanguage || 'zh'}`,
        );
      }
      return result;
    } catch (error) {
      const detail = [
        `[青译] tools:translate-text failed`,
        `code=${error.code || error.name || 'error'}`,
        `message=${error.message}`,
        `details=${JSON.stringify(error.details || null)}`,
        error.stack || '',
      ].join('\n');
      console.error(detail);
      writeStartupLog(detail);
      throw error;
    }
  });
  handle('screenshot:capture', async (payload) => {
    setActivity('识别中', '截图识别');
    try {
      return await captureScreenshotRegion(payload);
    } catch (error) {
      throw new Error(`截图翻译失败：${error.message}`);
    } finally {
      closeScreenshotWindow();
      clearActivity();
    }
  });

  handle('screenshot:cancel', () => {
    closeScreenshotWindow();
    return true;
  });

  handle('tools:pick-image', async () => {
    const parent = isAlive(overlayWindow) ? overlayWindow : settingsWindow;
    settingsSuppressBlurHide = true;
    let result;
    try {
      result = await dialog.showOpenDialog(parent, {
        title: '选择需要识别的图片',
        properties: ['openFile'],
        filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
      });
    } finally {
      setTimeout(() => {
        settingsSuppressBlurHide = false;
      }, 350);
    }
    if (result.canceled || !result.filePaths?.[0]) return null;
    return getToolsService().recognizeImageFile(result.filePaths[0]);
  });
  handle('tools:clipboard-image', () => getToolsService().recognizeClipboardImage());
  handle('tools:enable-paste', (payload) => setImagePasteCapture(payload?.enabled !== false));

  ipcMain.on('overlay:menu-state', (event, open) => {
    if (!isTrustedAppEvent(event) || event.sender !== overlayWindow?.webContents) return;
    if (process.env.FUYI_POINTER_DEBUG === '1') {
      console.log(`[青译] menu-state=${Boolean(open)}`);
    }
    setOverlayMenuState(Boolean(open));
  });

  ipcMain.on('overlay:regions', (event, regions) => {
    if (!isTrustedAppEvent(event) || event.sender !== overlayWindow?.webContents) return;
    setOverlayInteractiveRegions(regions);
  });

  ipcMain.on('overlay:drag', (event, message) => {
    if (!isTrustedAppEvent(event) || event.sender !== overlayWindow?.webContents) return;
    handleOverlayDrag(message);
  });

  ipcMain.on('overlay:panel-interaction', (event, message) => {
    if (!isTrustedAppEvent(event) || event.sender !== overlayWindow?.webContents) return;
    overlayPanelInteracting = Boolean(message?.active);
    applyOverlayPointerMode();
  });

  ipcMain.on('ui:log', (event, message) => {
    if (!isTrustedAppEvent(event)) return;
    console.log(
      `[cyantrans ui] ${message?.event || 'event'} ${message?.detail || ''}`.trim(),
    );
  });
}

async function configureCapturePermissions() {
  const electronSession = session.defaultSession;

  electronSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const isCapture = Boolean(
      capture?.window && webContents === capture.window.webContents,
    );
    const allowed = isCapture && (permission === 'media' || permission === 'display-capture');
    callback(Boolean(allowed));
  });

  electronSession.setPermissionCheckHandler((webContents, permission) => {
    const isCapture = Boolean(
      capture?.window && webContents === capture.window.webContents,
    );
    return Boolean(isCapture && (permission === 'media' || permission === 'display-capture'));
  });

  electronSession.setDevicePermissionHandler((details) => {
    return Boolean(
      capture?.window &&
        details.frame?.webContents === capture.window.webContents &&
        details.deviceType === 'audioinput',
    );
  });

  await capture.installDisplayMediaHandler(electronSession);
}

async function finalizeCaptionWithAgent(entry) {
  let final = entry;
  const settings = settingsStore.getSettings();
  if (settings.agentPolish && entry?.source) {
    const agent = getAgentService();
    try {
      const enhanced = await agent.enhance({
        source: entry.source,
        translation: entry.translation || '',
        kind: 'asr',
        targetLanguage: entry.targetLanguage,
        sourceLanguage: entry.sourceLanguage,
      });
      if (enhanced.degraded) {
        sendToWindows('agent:notice', { text: 'Cyan 暂时无法回答，已切换为普通翻译' });
        final = entry;
      } else {
        final = {
          ...entry,
          source: enhanced.source || entry.source,
          translation: enhanced.translation || entry.translation || '',
          agent: { engine: enhanced.engine, degraded: false },
        };
      }
      sendToWindows('agent:final', {
        source: final.source,
        translation: final.translation,
        originalSource: entry.source,
        engine: enhanced.engine,
        degraded: enhanced.degraded,
      });
    } catch (error) {
      console.warn(`[青译] agent caption polish failed: ${error.message}`);
    }
  }
  recordHistory(final);
  maybeSpeakCaption(final);
}

function setupServiceListeners() {
  translation.on('status', () => {
    broadcastState();
  });

  translation.on('caption', (snapshot) => {
    lastCaption = snapshot;
    sendToWindows('caption:update', snapshot);
    if (lanService?.running) {
      const current = snapshot?.current;
      lanService.broadcast({
        type: 'caption',
        source: current?.source || '',
        translation: current?.translation || '',
      });
    }
  });

  translation.on('level', (payload) => {
    sendToWindows('level:update', payload);
  });

  translation.on('fatal', (error) => {
    runtime.fatalError = error?.message || '翻译连接中断。';
    if (runtime.fatalError && !runtime.starting) {
      runtime.fallback = true;
      runtime.fallbackReason = runtime.fatalError;
    }
    if (!runtime.starting) {
      void capture.stop().catch(() => {});
      broadcastState();
      offerRepairForError(error, runtime.fatalError);
    }
  });

  translation.on('captionFinalized', (entry) => {
    void finalizeCaptionWithAgent(entry);
  });

  capture.on('state', (message) => {
    sendToSettings('capture:update', message);
    if (message.state === 'capturing') {
      broadcastState();
    }
    if (message.state === 'ended' || message.state === 'error') {
      void handleCaptureFailure(message.detail || '音频捕获已中断。');
    }
    if (message.state === 'devicechange') {
      void handleCaptureFailure(
        message.detail || '音频设备已变更，请重新开始翻译。',
      );
    }
  });
}

// ---------------------------------------------------------------------------
// Smoke test harness
// ---------------------------------------------------------------------------

function screenshotDir() {
  const dir = path.join(ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function logDir() {
  const dir = path.join(ROOT, 'logs');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function captureDesktop(name) {
  const display = screen.getPrimaryDisplay();
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.round(display.size.width * display.scaleFactor),
      height: Math.round(display.size.height * display.scaleFactor),
    },
  });
  if (!sources[0]) return null;
  const target = path.join(screenshotDir(), name);
  fs.writeFileSync(target, sources[0].thumbnail.toPNG());
  return target;
}

async function captureWindow(win, name) {
  if (!isAlive(win)) return null;
  const image = await win.webContents.capturePage();
  const target = path.join(screenshotDir(), name);
  fs.writeFileSync(target, image.toPNG());
  return target;
}

async function waitForCondition(fn, timeoutMs = 10000, intervalMs = 150) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const result = await fn();
      if (result) return result;
    } catch {
      // Retry until timeout.
    }
    await delay(intervalMs);
  }
  return null;
}

async function readOverlayDom() {
  if (!isAlive(overlayWindow)) return null;
  return overlayWindow.webContents.executeJavaScript(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent?.trim() || '';
    const css = (selector, property) => {
      const node = document.querySelector(selector);
      return node ? getComputedStyle(node)[property] : '';
    };
    const visible = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return false;
      const style = getComputedStyle(node);
      return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.02;
    };
    const panel = document.querySelector('#subtitle-panel');
    return {
      menu: document.querySelector('#overlay-root')?.dataset.menu || '',
      menuScreen: document.querySelector('#overlay-root')?.dataset.screen || '',
      state: document.querySelector('#overlay-root')?.dataset.state || '',
      orbExpanded: document.querySelector('#orb')?.getAttribute('aria-expanded') || '',
      menuDiskVisible: visible('#menu-disk'),
      menuDiskOpacity: css('#menu-disk', 'opacity'),
      menuDiskTransform: css('#menu-disk', 'transform'),
      primaryScreenVisible: visible('#primary-screen'),
      speechScreenVisible: visible('#speech-screen'),
      speechChoices: [...document.querySelectorAll('[data-source]')].map((node) => ({
        source: node.dataset.source,
        label: node.querySelector('.speech-choice-label')?.textContent?.trim() || '',
        current: node.classList.contains('is-current'),
      })),
      itemOpacity: css('[data-action="speech"]', 'opacity'),
      itemTransform: css('[data-action="speech"]', 'transform'),
      panelVisible: panel?.classList.contains('is-visible') && visible('#subtitle-panel'),
      panelAriaHidden: panel?.getAttribute('aria-hidden') || '',
      panelState: text('#panel-state-label'),
      panelSource: text('#panel-source-badge'),
      panelEngine: text('#panel-engine'),
      history: [...document.querySelectorAll('#panel-history .history-row')].map(
        (row) => ({
          source: row.querySelector('.history-source')?.textContent?.trim() || '',
          translation:
            row.querySelector('.history-translation')?.textContent?.trim() || '',
        }),
      ),
      previous:
        document.querySelector('#panel-history .history-row:last-child .history-translation')
          ?.textContent?.trim() || '',
      source: text('#panel-source-line'),
      translation: text('#panel-translation'),
      placeholder: text('#panel-placeholder'),
      error: text('#panel-error-text'),
      panelActionsVisible: visible('#panel-actions'),
      panelRetryVisible: visible('#panel-retry'),
      panelCollapsed: panel?.classList.contains('is-collapsed') || false,
      timer: text('#panel-timer'),
      toast: document.querySelector('#ui-toast')?.hidden ? '' : text('#ui-toast'),
      disabledActions: [...document.querySelectorAll('[data-action]:disabled')].map(
        (node) => node.dataset.action,
      ),
      menuLocks: document.querySelectorAll('.menu-item-lock').length,
      translationFontSize: getComputedStyle(document.documentElement).getPropertyValue('--translation-size').trim(),
      panelAlpha: getComputedStyle(document.documentElement).getPropertyValue('--panel-alpha').trim(),
      activeSourceTags: [...document.querySelectorAll('.speech-choice.is-current')].map((node) => node.dataset.source),
      panelCount: document.querySelectorAll('.subtitle-panel').length,
    };
  })()`);
}

async function clickOverlay(selector) {
  if (!isAlive(overlayWindow)) return false;
  return overlayWindow.webContents.executeJavaScript(
    `(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return false; node.click(); return true; })()`,
  );
}

async function finishSmoke(stage, result, success) {
  result.success = Boolean(success);
  result.timestamp = new Date().toISOString();
  result.platform = process.platform;
  result.stage = stage;
  result.windows = {
    overlay: isAlive(overlayWindow)
      ? {
          id: overlayWindow.id,
          bounds: overlayWindow.getBounds(),
          visible: overlayWindow.isVisible(),
          alwaysOnTop: overlayWindow.isAlwaysOnTop(),
          focusable: overlayWindow.isFocusable(),
          focused: overlayWindow.isFocused(),
        }
      : null,
    settings: isAlive(settingsWindow)
      ? {
          id: settingsWindow.id,
          bounds: settingsWindow.getBounds(),
          visible: settingsWindow.isVisible(),
          focused: settingsWindow.isFocused(),
        }
      : null,
    browserWindowCount: BrowserWindow.getAllWindows().length,
  };
  result.finalState = buildPublicState();

  setOverlayMenuState(false);
  unregisterMenuEscape();
  try {
    if (isAlive(overlayWindow)) overlayWindow.webContents.send('menu:close');
    if (translation?.state !== 'idle') await translation.stop();
    if (capture) await capture.stop();
    if (isAlive(settingsWindow)) settingsWindow.close();
  } catch {
    // Best effort before exit.
  }

  fs.writeFileSync(
    path.join(logDir(), `${stage}-smoke.json`),
    JSON.stringify(result, null, 2),
  );
  console.log(`[青译] ${stage} smoke ${result.success ? 'PASS' : 'FAIL'} ${JSON.stringify(result)}`);
  setTimeout(() => app.exit(success ? 0 : 1), 450);
}

function windowSnapshot() {
  if (!isAlive(overlayWindow)) return null;
  return {
    windowId: overlayWindow.id,
    webContentsId: overlayWindow.webContents.id,
    bounds: overlayWindow.getBounds(),
    visible: overlayWindow.isVisible(),
    alwaysOnTop: overlayWindow.isAlwaysOnTop(),
    focusable: overlayWindow.isFocusable(),
    focused: overlayWindow.isFocused(),
    loading: overlayWindow.webContents.isLoading(),
  };
}

async function readAnimationStyles() {
  if (!isAlive(overlayWindow)) return null;
  return overlayWindow.webContents.executeJavaScript(`(() => {
    const root = document.querySelector('#overlay-root');
    const disk = document.querySelector('#menu-disk');
    const speech = document.querySelector('[data-action="speech"]');
    const diskStyle = getComputedStyle(disk);
    const itemStyle = getComputedStyle(speech);
    return {
      menu: root?.dataset.menu || '',
      screen: root?.dataset.screen || '',
      diskVisibility: diskStyle.visibility,
      diskOpacity: Number(diskStyle.opacity),
      diskTransform: diskStyle.transform,
      itemOpacity: Number(itemStyle.opacity),
      itemTransform: itemStyle.transform,
    };
  })()`);
}

async function runStage1Smoke() {
  await overlayReadyPromise;
  await delay(900);
  const result = {
    screenshots: {},
    errors: [],
    stability: {},
    hitTest: {},
  };

  const initialWindow = windowSnapshot();
  const initialDom = await readOverlayDom();
  result.initial = initialDom;
  result.initialWindow = initialWindow;
  result.screenshots.collapsed = await captureWindow(
    overlayWindow,
    'stage1-collapsed.png',
  );
  result.screenshots.desktopCollapsed = await captureDesktop(
    'stage1-desktop-collapsed.png',
  );

  // Track any second window, renderer navigation or renderer crash during the
  // whole open/close sequence.
  let windowsCreatedDuringTest = 0;
  let overlayReloads = 0;
  let rendererGone = false;
  const onWindowCreated = () => {
    windowsCreatedDuringTest += 1;
  };
  const onLoadStart = () => {
    overlayReloads += 1;
  };
  const onRendererGone = () => {
    rendererGone = true;
  };
  app.on('browser-window-created', onWindowCreated);
  overlayWindow.webContents.on('did-start-loading', onLoadStart);
  overlayWindow.webContents.on('render-process-gone', onRendererGone);

  const content = overlayWindow.getContentBounds();
  const setTestCursor = (x, y) => {
    overlayTestCursor = {
      x: Math.round(content.x + x),
      y: Math.round(content.y + y),
    };
    checkOverlayCursor();
  };
  const orbCenter = overlayInteractiveRegions?.orb
    ? {
        x: overlayInteractiveRegions.orb.x + overlayInteractiveRegions.orb.width / 2,
        y: overlayInteractiveRegions.orb.y + overlayInteractiveRegions.orb.height / 2,
      }
    : { x: content.width / 2, y: content.height / 2 };
  const blankPoint = { x: 44, y: 44 };

  // 1. Collapsed: the transparent region must be click-through, the orb must
  //    become interactive on hover, and neither state may require focus.
  setTestCursor(blankPoint.x, blankPoint.y);
  await delay(100);
  const blankState = buildPublicState();
  result.hitTest.blank = {
    pointerInteractive: blankState.overlayInteraction?.pointerInteractive,
    ignoringMouse: blankState.overlayInteraction?.ignoringMouse,
  };
  setTestCursor(orbCenter.x, orbCenter.y);
  await delay(100);
  const hoverState = buildPublicState();
  result.hitTest.orbHover = {
    pointerInteractive: hoverState.overlayInteraction?.pointerInteractive,
    ignoringMouse: hoverState.overlayInteraction?.ignoringMouse,
  };

  // 2. Open and sample while the CSS transition is still running.
  const clickedOrb = await clickOverlay('#orb');
  await delay(110);
  const midOpenStyles = await readAnimationStyles();
  const midOpenWindow = windowSnapshot();
  result.animation = { midOpenStyles, midOpenWindow };
  result.screenshots.openMid = await captureWindow(
    overlayWindow,
    'stage1-animation-open.png',
  );

  await delay(380);
  const openDom = await readOverlayDom();
  const openStyles = await readAnimationStyles();
  const openWindow = windowSnapshot();
  const escapeRegistered =
    buildPublicState().overlayInteraction?.escapeRegistered === true;
  result.open = { dom: openDom, styles: openStyles, window: openWindow };
  result.screenshots.menu = await captureWindow(overlayWindow, 'stage1-menu.png');
  result.screenshots.desktopMenu = await captureDesktop('stage1-desktop-menu.png');

  const disabledDom = await readOverlayDom();
  result.disabledMenuItems = {
    disabled: disabledDom?.disabledActions || [],
    locks: disabledDom?.menuLocks || 0,
  };
  result.screenshots.disabledItems = await captureWindow(
    overlayWindow,
    'stage1-disabled-items.png',
  );

  // 3. While the menu is open, outside clicks must be captured by the backdrop.
  //    Park the synthetic cursor far away from the disk and deliver a real
  //    renderer mouse click at that blank point.
  setTestCursor(blankPoint.x, blankPoint.y);
  await delay(80);
  const outsideBefore = buildPublicState();
  result.hitTest.menuOpenBlank = {
    menuOpen: outsideBefore.overlayInteraction?.menuOpen,
    ignoringMouse: outsideBefore.overlayInteraction?.ignoringMouse,
  };
  overlayWindow.webContents.sendInputEvent({
    type: 'mouseMove',
    x: blankPoint.x,
    y: blankPoint.y,
  });
  overlayWindow.webContents.sendInputEvent({
    type: 'mouseDown',
    x: blankPoint.x,
    y: blankPoint.y,
    button: 'left',
    clickCount: 1,
  });
  overlayWindow.webContents.sendInputEvent({
    type: 'mouseUp',
    x: blankPoint.x,
    y: blankPoint.y,
    button: 'left',
    clickCount: 1,
  });
  await delay(110);
  const midCloseStyles = await readAnimationStyles();
  const midCloseWindow = windowSnapshot();
  result.animation.midCloseStyles = midCloseStyles;
  result.animation.midCloseWindow = midCloseWindow;
  result.screenshots.closeMid = await captureWindow(
    overlayWindow,
    'stage1-animation-close.png',
  );

  await delay(360);
  const closedDom = await readOverlayDom();
  const closedWindow = windowSnapshot();
  result.closed = closedDom;
  result.closedWindow = closedWindow;
  result.screenshots.collapsedAgain = await captureWindow(
    overlayWindow,
    'stage1-collapsed-again.png',
  );

  // 4. After collapse the transparent region must become click-through again.
  setTestCursor(blankPoint.x, blankPoint.y);
  await delay(100);
  const restoredBlankState = buildPublicState();
  result.hitTest.afterCloseBlank = {
    pointerInteractive: restoredBlankState.overlayInteraction?.pointerInteractive,
    ignoringMouse: restoredBlankState.overlayInteraction?.ignoringMouse,
  };

  const sameWindowAfterMenu =
    closedWindow?.windowId === initialWindow?.windowId &&
    closedWindow?.webContentsId === initialWindow?.webContentsId;
  const boundsStable =
    JSON.stringify(midOpenWindow?.bounds) === JSON.stringify(initialWindow?.bounds) &&
    JSON.stringify(midCloseWindow?.bounds) === JSON.stringify(initialWindow?.bounds) &&
    JSON.stringify(closedWindow?.bounds) === JSON.stringify(initialWindow?.bounds);
  const stayedVisible =
    midOpenWindow?.visible === true &&
    openWindow?.visible === true &&
    midCloseWindow?.visible === true &&
    closedWindow?.visible === true;
  const stayedTopmost =
    midOpenWindow?.alwaysOnTop === true &&
    midCloseWindow?.alwaysOnTop === true &&
    closedWindow?.alwaysOnTop === true;
  const noReloadOrNewWindow = overlayReloads === 0 && windowsCreatedDuringTest === 0;
  const midOpenAnimated =
    midOpenStyles?.menu === 'open' &&
    midOpenStyles.diskVisibility === 'visible' &&
    midOpenStyles.diskOpacity > 0.05 &&
    midOpenStyles.diskOpacity < 1;
  const midCloseAnimated =
    midCloseStyles?.menu === 'closed' &&
    midCloseStyles.diskVisibility === 'visible' &&
    midCloseStyles.diskOpacity > 0.001 &&
    midCloseStyles.diskOpacity < 1;
  const disabledPlaceholders =
    disabledDom?.disabledActions?.length === 0 &&
    disabledDom?.menuLocks === 0;
  const menuClosedOnOutsideClick = closedDom?.menu === 'closed';
  const passThroughAnomaly =
    result.hitTest.blank.ignoringMouse === true &&
    result.hitTest.blank.pointerInteractive === false &&
    result.hitTest.orbHover.ignoringMouse === false &&
    result.hitTest.orbHover.pointerInteractive === true &&
    result.hitTest.menuOpenBlank.menuOpen === true &&
    result.hitTest.menuOpenBlank.ignoringMouse === false &&
    result.hitTest.afterCloseBlank.ignoringMouse === true &&
    result.hitTest.afterCloseBlank.pointerInteractive === false;

  const assertions = {
    visible: initialWindow.visible,
    alwaysOnTop: initialWindow.alwaysOnTop,
    notFocusable: initialWindow.focusable === false,
    notFocused: initialWindow.focused === false,
    initialMenuClosed: initialDom.menu === 'closed',
    orbClicked: clickedOrb,
    menuOpened: openDom.menu === 'open' && openStyles.diskVisibility === 'visible',
    diskAnimated: openStyles.diskOpacity > 0.85,
    menuItemsStaggered: openStyles.itemOpacity > 0.9,
    midOpenAnimated,
    midCloseAnimated,
    disabledPlaceholders,
    menuClosedOnOutsideClick,
    sameWindowAfterMenu,
    boundsStable,
    stayedVisible,
    stayedTopmost,
    noReloadOrNewWindow,
    noRendererCrash: rendererGone === false,
    passThroughStateMachineOk: passThroughAnomaly,
    interactiveRegionsReported:
      restoredBlankState.overlayInteraction?.regionsReported === true,
    escapeRegistered,
    browserWindowCount: BrowserWindow.getAllWindows().length,
  };
  result.stability = {
    windowsCreatedDuringTest,
    overlayReloads,
    rendererGone,
    midOpenWindow,
    midCloseWindow,
    closedWindow,
  };
  result.assertions = assertions;

  overlayTestCursor = null;
  checkOverlayCursor();
  overlayWindow.webContents.removeListener('did-start-loading', onLoadStart);
  overlayWindow.webContents.removeListener('render-process-gone', onRendererGone);
  app.removeListener('browser-window-created', onWindowCreated);

  const success =
    assertions.visible &&
    assertions.alwaysOnTop &&
    assertions.notFocusable &&
    assertions.notFocused &&
    assertions.initialMenuClosed &&
    assertions.orbClicked &&
    assertions.menuOpened &&
    assertions.diskAnimated &&
    assertions.menuItemsStaggered &&
    assertions.midOpenAnimated &&
    assertions.midCloseAnimated &&
    assertions.disabledPlaceholders &&
    assertions.menuClosedOnOutsideClick &&
    assertions.sameWindowAfterMenu &&
    assertions.boundsStable &&
    assertions.stayedVisible &&
    assertions.stayedTopmost &&
    assertions.noReloadOrNewWindow &&
    assertions.noRendererCrash &&
    assertions.passThroughStateMachineOk &&
    assertions.interactiveRegionsReported &&
    assertions.escapeRegistered &&
    assertions.browserWindowCount === 1;
  await finishSmoke('stage1', result, success);
}

async function openSpeechMenuViaUi() {
  const current = await readOverlayDom();
  if (current?.menu !== 'open') {
    await clickOverlay('#orb');
    await delay(380);
  }
  await clickOverlay('[data-action="speech"]');
  await delay(420);
}

async function startSourceViaUi(source) {
  await clickOverlay(`[data-source="${source}"]`);
  await waitForCondition(
    async () => {
      const dom = await readOverlayDom();
      return dom?.menu === 'closed';
    },
    2500,
    100,
  );
}

async function playLoopbackTestTone() {
  if (!isAlive(overlayWindow)) return false;
  return overlayWindow.webContents.executeJavaScript(
    `(() => {
      const ctx = new AudioContext();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.025;
      oscillator.frequency.value = 660;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      const start = () => {
        oscillator.start();
        setTimeout(async () => {
          try { oscillator.stop(); await ctx.close(); } catch {}
        }, 1100);
      };
      if (ctx.state === 'suspended') ctx.resume().then(start).catch(() => {});
      else start();
      return true;
    })()`,
    true,
  );
}

async function runStage2Smoke() {
  const initialSource = process.env.FUYI_SMOKE_SOURCE || 'system';
  const result = {
    audioSource: initialSource,
    screenshots: {},
    errors: [],
    attempts: [],
  };

  await settingsStore.save({ engine: 'demo', audioSource: initialSource });
  broadcastSettings();
  await overlayReadyPromise;
  await delay(600);
  const overlayIdBefore = overlayWindow.id;

  await openSpeechMenuViaUi();
  const speechDom = await readOverlayDom();
  const speechMenuShot = await captureWindow(
    overlayWindow,
    'stage2-speech-menu.png',
  );
  result.speechMenu = speechDom;
  result.screenshots.speechMenu = speechMenuShot;

  let selectedSource = initialSource;
  await startSourceViaUi(selectedSource);
  let ready = await waitForCondition(
    () => capture.getMetrics().frames > 0 && buildPublicState().state === 'live',
    24000,
    250,
  );
  result.attempts.push({
    source: selectedSource,
    ok: Boolean(ready),
    state: buildPublicState().state,
    error: buildPublicState().error,
  });

  if (!ready && selectedSource !== 'mic') {
    result.errors.push(
      `媒体声音捕获未就绪：${buildPublicState().error || '未知错误'}，尝试麦克风降级。`,
    );
    selectedSource = 'mic';
    await openSpeechMenuViaUi();
    await startSourceViaUi('mic');
    ready = await waitForCondition(
      () => capture.getMetrics().frames > 0 && buildPublicState().state === 'live',
      18000,
      250,
    );
    result.attempts.push({
      source: 'mic',
      ok: Boolean(ready),
      state: buildPublicState().state,
      error: buildPublicState().error,
    });
  }

  let tonePlayed = false;
  if (ready) {
    tonePlayed = await playLoopbackTestTone();
    await delay(1500);
  }

  const captionsReady = await waitForCondition(
    async () => {
      const dom = await readOverlayDom();
      return dom && dom.source && dom.translation ? dom : null;
    },
    12000,
    250,
  );

  await delay(900);
  const metrics = capture.getMetrics();
  const dom = await readOverlayDom();
  result.audioSource = selectedSource;
  result.audio = {
    frames: metrics.frames,
    bytes: metrics.bytes,
    sampleRate: metrics.sampleRate,
    backend: metrics.backend,
    maxRms: Number(metrics.maxRms.toFixed(5)),
    source: metrics.source,
    trackLabel: metrics.trackLabel,
    active: metrics.active,
    tonePlayed,
  };
  result.overlayDom = dom;
  result.state = buildPublicState();
  result.captionsRendered = Boolean(captionsReady);
  result.screenshots.captions = await captureWindow(
    overlayWindow,
    'stage2-captions.png',
  );
  result.screenshots.desktopCaptions = await captureDesktop(
    'stage2-desktop-captions.png',
  );

  const assertions = {
    visible: overlayWindow.isVisible(),
    alwaysOnTop: overlayWindow.isAlwaysOnTop(),
    notFocusable: !overlayWindow.isFocusable(),
    notFocused: !overlayWindow.isFocused(),
    sameOverlayWindow: overlayWindow.id === overlayIdBefore,
    speechMenuOpened:
      speechDom?.menu === 'open' &&
      speechDom?.menuScreen === 'speech' &&
      speechDom?.speechChoices?.length === 2,
    twoSourcesListed:
      speechDom?.speechChoices?.some((choice) => choice.source === 'mic') &&
      speechDom?.speechChoices?.some((choice) => choice.source === 'system'),
    menuClosedAfterSelection: dom?.menu === 'closed',
    panelVisibleAfterMenuClosed: Boolean(dom?.panelVisible),
    audioFrames: metrics.frames,
    sampleRate: metrics.sampleRate,
    audioBackend: metrics.backend,
    loopbackCarriesAudio:
      selectedSource !== 'system' || metrics.maxRms > 0.0005,
    tonePlayed,
    bilingual: Boolean(dom?.source && dom?.translation),
    captionsRendered: Boolean(captionsReady),
  };
  result.assertions = assertions;

  const backendMatchesSource =
    selectedSource === 'system'
      ? assertions.audioBackend === 'wasapi-native'
      : assertions.audioBackend === 'chromium';
  assertions.backendMatchesSource = backendMatchesSource;

  const success =
    assertions.visible &&
    assertions.alwaysOnTop &&
    assertions.notFocusable &&
    assertions.notFocused &&
    assertions.sameOverlayWindow &&
    assertions.speechMenuOpened &&
    assertions.twoSourcesListed &&
    assertions.menuClosedAfterSelection &&
    assertions.panelVisibleAfterMenuClosed &&
    assertions.audioFrames > 0 &&
    assertions.sampleRate === 24000 &&
    backendMatchesSource &&
    assertions.loopbackCarriesAudio &&
    assertions.bilingual &&
    assertions.captionsRendered;
  await finishSmoke('stage2', result, success);
}

async function runStage3Smoke() {
  const result = { screenshots: {}, errors: [], attempts: [] };
  await overlayReadyPromise;
  const preferredSource = process.env.FUYI_SMOKE_SOURCE || 'system';
  await settingsStore.save({
    engine: 'demo',
    audioSource: preferredSource,
    fontSize: 34,
    backgroundOpacity: 0.7,
    silenceMs: 650,
    clickThrough: false,
    showPrevious: true,
  });
  broadcastSettings();
  await delay(600);
  const overlayIdBefore = overlayWindow.id;

  await openSpeechMenuViaUi();
  let selectedSource = preferredSource;
  await startSourceViaUi(selectedSource);
  let ready = await waitForCondition(
    () => capture.getMetrics().frames > 0 && buildPublicState().state === 'live',
    24000,
    250,
  );
  result.attempts.push({ source: selectedSource, ok: Boolean(ready) });
  if (!ready && selectedSource !== 'mic') {
    result.errors.push('媒体声音捕获未就绪，尝试麦克风降级。');
    selectedSource = 'mic';
    await openSpeechMenuViaUi();
    await startSourceViaUi('mic');
    ready = await waitForCondition(
      () => capture.getMetrics().frames > 0 && buildPublicState().state === 'live',
      18000,
      250,
    );
    result.attempts.push({ source: 'mic', ok: Boolean(ready) });
  }

  const captionsReady = await waitForCondition(async () => {
    const dom = await readOverlayDom();
    return dom?.source && dom?.translation ? dom : null;
  }, 12000, 250);

  // Demo lines have deliberate pauses; wait for the segmenter to roll the
  // previous caption over, proving that silence-based line splitting is active.
  const previousObserved = Boolean(
    await waitForCondition(() => Boolean(lastCaption?.previous), 12000, 250),
  );
  await waitForCondition(async () => {
    const dom = await readOverlayDom();
    return (
      dom?.translation &&
      dom.translation.length > 12 &&
      /[。！？.!?]$/u.test(dom.translation)
    );
  }, 7000, 180);

  await delay(500);
  const metrics = capture.getMetrics();
  const closedDom = await readOverlayDom();
  const closedState = buildPublicState();
  result.audioSource = selectedSource;
  result.audio = {
    frames: metrics.frames,
    bytes: metrics.bytes,
    sampleRate: metrics.sampleRate,
    source: metrics.source,
    trackLabel: metrics.trackLabel,
    maxRms: Number(metrics.maxRms.toFixed(5)),
    active: metrics.active,
  };
  result.overlayDom = closedDom;
  result.state = closedState;
  result.previousObserved = previousObserved;
  result.captionsRendered = Boolean(captionsReady);
  result.lastCaption = lastCaption;
  result.screenshots.panel = await captureWindow(
    overlayWindow,
    'stage3-panel.png',
  );
  result.screenshots.desktopPanel = await captureDesktop(
    'stage3-desktop-panel.png',
  );

  // Open the radial menu while subtitles are live; the panel hides during the
  // menu animation but its content and session stay alive.
  await clickOverlay('#orb');
  await delay(460);
  const menuDom = await readOverlayDom();
  result.menuOpenDom = menuDom;
  result.screenshots.menuWhileLive = await captureWindow(
    overlayWindow,
    'stage3-menu-while-live.png',
  );

  // This is the exact renderer event dispatched by the main process when the
  // scoped global Escape shortcut fires.
  overlayWindow.webContents.send('menu:close');
  await delay(460);
  const restoredDom = await readOverlayDom();
  result.afterEscapeDom = restoredDom;
  result.screenshots.panelRestored = await captureWindow(
    overlayWindow,
    'stage3-panel-restored.png',
  );

  await openSettingsWindow();
  await delay(800);
  result.screenshots.settingsTop = await captureWindow(
    settingsWindow,
    'stage3-settings-top.png',
  );
  await settingsWindow.webContents.executeJavaScript(
    `document.querySelector('#appearance-heading')?.scrollIntoView({block:'start'}); true;`,
  );
  await delay(500);
  result.screenshots.settingsAppearance = await captureWindow(
    settingsWindow,
    'stage3-settings-appearance.png',
  );

  result.settings = getSettingsPublic();
  const assertions = {
    sameOverlayWindow: overlayWindow.id === overlayIdBefore,
    live: closedState.state === 'live',
    audioFrames: metrics.frames,
    bilingual: Boolean(closedDom?.source && closedDom?.translation),
    captionsRendered: Boolean(captionsReady),
    previousObserved,
    panelVisibleAfterMenuClosed: Boolean(closedDom?.panelVisible),
    panelHiddenWhileMenuOpen: Boolean(menuDom && !menuDom.panelVisible && menuDom.menu === 'open'),
    panelRestoredAfterEscape:
      restoredDom?.menu === 'closed' &&
      Boolean(restoredDom?.panelVisible) &&
      Boolean(restoredDom?.translation),
    previousLineVisible: Boolean(restoredDom?.previous),
    renderedFontSize: restoredDom?.translationFontSize,
    renderedPanelAlpha: restoredDom?.panelAlpha,
    settingsOpen: isAlive(settingsWindow) && settingsWindow.isVisible(),
    singleSubtitlePanel: closedDom?.panelCount === 1,
  };
  result.assertions = assertions;

  const success =
    assertions.sameOverlayWindow &&
    assertions.live &&
    assertions.audioFrames > 0 &&
    assertions.bilingual &&
    assertions.captionsRendered &&
    assertions.previousObserved &&
    assertions.panelVisibleAfterMenuClosed &&
    assertions.panelHiddenWhileMenuOpen &&
    assertions.panelRestoredAfterEscape &&
    assertions.previousLineVisible &&
    assertions.renderedFontSize === '34px' &&
    Number(assertions.renderedPanelAlpha) === 0.7 &&
    assertions.settingsOpen &&
    assertions.singleSubtitlePanel;
  await finishSmoke('stage3', result, success);
}

async function runSmoke() {
  if (smokeStarted) return;
  smokeStarted = true;
  await delay(200);
  if (SMOKE_STAGE === 'stage1') return runStage1Smoke();
  if (SMOKE_STAGE === 'stage2') return runStage2Smoke();
  if (SMOKE_STAGE === 'stage3') return runStage3Smoke();
  console.error(`[青译] unknown smoke stage: ${SMOKE_STAGE}`);
  app.exit(2);
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

app.whenReady().then(async () => {
  if (IS_HEADLESS) {
    let exitCode = 2;
    try {
      exitCode = await runHeadlessCli(HEADLESS_ARGS);
    } catch (error) {
      safeHeadlessWrite(process.stderr, `错误：${error.message || String(error)}\n`);
      exitCode = 1;
    }
    setTimeout(() => app.exit(exitCode), 80);
    return;
  }
  migrateLegacyLog();
  writeStartupLog('whenReady');
  settingsStore = new SettingsStore({
    userDataDir: app.getPath('userData'),
    safeStorage,
  });
  await settingsStore.initialize();
  loadUsageStats();
  initializeHistoryStore();

  translation = new TranslationService();
  capture = new AudioCaptureController({
    BrowserWindow,
    ipcMain,
    desktopCapturer,
    screen,
  });
  capture.setAudioHandler((buffer, rms, durationMs) => {
    translation.handleAudio(buffer, rms, durationMs);
  });

  setupServiceListeners();
  registerIpc();
  await configureCapturePermissions();

  overlayWindow = createOverlayWindow();
  registerGlobalShortcuts();
  createTray();
  startFullscreenDetector();
  void backgroundUpdateCheck();
  writeStartupLog('overlay + tray ready');

  if (!IS_SMOKE && settingsStore.getSettings().selectionTranslate) {
    void getSelectionService()
      .start()
      .then((started) => writeStartupLog(`selection hook started=${started}`))
      .catch((error) => writeStartupLog(`selection hook failed: ${error.message}`));
  }

  // Lazy loading: the LLM stays unloaded at startup and only enters memory
  // when the user actually starts translating or uses a tool. Idle release
  // unloads it again after IDLE_RELEASE_MS of inactivity.



  if (!IS_SMOKE) {
    applyLoginSetting(settingsStore.getSettings().launchAtLogin);
    setupPowerMonitor();
    if (!settingsStore.getSettings().onboardingSeen) {
      const onboardingTimer = setTimeout(() => {
        void openSettingsWindow().catch((error) => {
          writeStartupLog(`unable to open onboarding: ${error.message}`);
        });
      }, 900);
      onboardingTimer.unref?.();
    }
  }

  if (IS_SMOKE) {
    // Smoke mode is deterministic and must not depend on user storage.
    const desiredSource = process.env.FUYI_SMOKE_SOURCE;
    if (desiredSource === 'mic' || desiredSource === 'system') {
      await settingsStore.save({ audioSource: desiredSource });
    }
    try {
      await runSmoke();
    } catch (error) {
      console.error('[青译] smoke failed', error);
      app.exit(1);
    }
  }

  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) {
      overlayWindow = createOverlayWindow();
    } else if (isAlive(overlayWindow)) {
      overlayWindow.showInactive();
    }
  });

  app.on('second-instance', () => {
    void openSettingsWindow();
  });
}).catch((error) => {
  writeStartupLog('startup failed: ' + (error?.stack || error));
  try {
    dialog.showErrorBox('青译无法启动', String(error?.message || error));
  } catch {
    // Dialog is unavailable before the app is ready.
  }
  app.quit();
});

app.on('before-quit', () => {
  appQuitting = true;
  stopFullscreenDetector();
  void agentService?.release().catch(() => {});
  void lanService?.stop().catch(() => {});
  void translation?.stop().catch(() => {});
  try {
    historyStore?.close();
  } catch {
    // Best-effort SQLite close.
  }
  historyStore = null;
  stopOverlayCursorPolling();
  clearOverlayDragWatchdog();
  unregisterMenuEscape();
  globalShortcut.unregisterAll();
  tray?.destroy();
  tray = null;
});

app.on('will-quit', () => {
  try {
    selectionService?.destroy();
  } catch {
    // Best effort.
  }
  capture?.destroy();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || appQuitting) app.quit();
});


















