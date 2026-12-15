'use strict';

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.join(__dirname, '..', '..', '..');

function resolveLocalDataDir(explicit) {
  if (typeof explicit === 'string' && explicit.trim()) {
    return path.resolve(explicit.trim());
  }
  const configured = process.env.FUYI_LOCAL_DATA_DIR;
  if (typeof configured === 'string' && configured.trim()) {
    return path.resolve(configured.trim());
  }
  return path.join(REPO_ROOT, 'local-data');
}

function buildLocalPaths(dataDir = resolveLocalDataDir()) {
  const root = path.resolve(dataDir);
  return {
    dataDir: root,
    modelsDir: path.join(root, 'models', 'whisper'),
    logsDir: path.join(root, 'logs'),
    localAppData: path.join(root, 'cache'),
    tmpDir: path.join(root, 'tmp'),
  };
}

function ensureLocalDirectories(dataDir) {
  const paths = buildLocalPaths(dataDir);
  for (const key of [
    'modelsDir',
    'logsDir',
    'localAppData',
    'tmpDir',
  ]) {
    fs.mkdirSync(paths[key], { recursive: true });
  }
  return paths;
}

/**
 * Environment for the Python worker. Everything writable stays under the
 * workspace data directory, and the OpenAI key is deliberately removed so the
 * offline path cannot accidentally inherit credentials.
 */
function buildWorkerEnv({ dataDir, baseEnv = process.env } = {}) {
  const paths = buildLocalPaths(dataDir);
  const env = { ...baseEnv };
  delete env.OPENAI_API_KEY;
  delete env.OPENAI_BASE_URL;
  delete env.LIBRETRANSLATE_API_KEY;

  env.FUYI_LOCAL_DATA_DIR = paths.dataDir;
  env.PYTHONIOENCODING = 'utf-8';
  env.PYTHONUTF8 = '1';
  env.PYTHONUNBUFFERED = '1';
  env.PYTHONDONTWRITEBYTECODE = '1';
  // MiniSBD's Windows cache uses %LOCALAPPDATA%, not XDG.
  env.LOCALAPPDATA = paths.localAppData;
  // workspace instead of the host user's temp directory.
  env.TEMP = paths.tmpDir;
  env.TMP = paths.tmpDir;
  env.TMPDIR = paths.tmpDir;

  return env;
}

function resolvePythonPath({
  pythonPath,
  root = REPO_ROOT,
  platform = process.platform,
  existsSync = fs.existsSync,
} = {}) {
  const explicit = typeof pythonPath === 'string' ? pythonPath.trim() : '';
  if (explicit) return explicit;

  const fromEnv = process.env.FUYI_PYTHON_PATH;
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim();

  const exeDir = path.dirname(process.execPath);
  const workdir = process.cwd();
  const roots = [
    root,
    path.resolve(exeDir, '..', '..'),
    path.resolve(exeDir, '..', '..', '..'),
    workdir,
  ];
  const candidates = roots.flatMap((candidateRoot) =>
    platform === 'win32'
      ? [path.join(candidateRoot, '.venv', 'Scripts', 'python.exe')]
      : [path.join(candidateRoot, '.venv', 'bin', 'python')],
  );
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return candidate;
    } catch {
      // Fall through to PATH lookup.
    }
  }
  return platform === 'win32' ? 'python' : 'python3';
}

function workerScriptPath(root = REPO_ROOT) {
  return path.join(root, 'scripts', 'local', 'local_worker.py');
}

/**
 * Prefer the PyInstaller worker bundled under resources/bin. In development or
 * when the bundled worker is absent, fall back to the Python script runtime.
 */
function resolveWorkerCommand({
  pythonPath,
  executablePath,
  root = REPO_ROOT,
  resourcesPath = process.resourcesPath,
  existsSync = fs.existsSync,
} = {}) {
  const explicitExe = executablePath || process.env.FUYI_LOCAL_WORKER_EXE;
  if (explicitExe) return { command: explicitExe, args: [], bundled: true };
  const packaged = Boolean(resourcesPath) && process.defaultApp !== true;
  const packagedWorker = packaged
    ? path.join(resourcesPath, 'bin', 'local-worker', 'local-worker.exe')
    : null;
  const candidates = [
    packagedWorker,
    packaged ? path.join(resourcesPath, 'bin', 'local-worker.exe') : null,
    // Allow an explicitly generated worker during development, but never
    // silently replace the developer Python environment with it.
    process.env.FUYI_USE_BUNDLED_WORKER === '1'
      ? path.join(root, 'bin', 'local-worker', 'local-worker.exe')
      : null,
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return { command: candidate, args: [], bundled: true };
    } catch {
      // Try the next candidate.
    }
  }
  if (packaged && !process.env.FUYI_PYTHON_PATH) {
    // In a packaged build a missing worker must surface as “engine file
    // missing”, never as a Python dependency error the user cannot fix.
    return { command: packagedWorker, args: [], bundled: true };
  }
  return {
    command: resolvePythonPath({ pythonPath, root, existsSync }),
    args: ['-B', workerScriptPath(root)],
    bundled: false,
  };
}

/**
 * Python path plus a user-facing hint used when spawn fails with ENOENT.
 */
function pythonEnvironmentHint() {
  return (
    '未找到可用的 Python 运行时。请打开设置准备 Cyan 核心组件，' +
    '或安装兼容的 Python 运行时。'
  );
}

/**
 * A packaged build must ship the PyInstaller worker under resources/bin.
 * When that file is missing we surface the exact expected path instead of
 * silently falling back to a Python interpreter the user does not have.
 */
function bundledWorkerMissingHint(expectedPath) {
  return (
    `本地引擎文件缺失：${expectedPath || 'resources/bin/local-worker/local-worker.exe'}。` +
    '安装包可能不完整，请重新安装青译，或点击“修复本地环境”。'
  );
}


module.exports = {
  REPO_ROOT,
  bundledWorkerMissingHint,
  buildLocalPaths,
  buildWorkerEnv,
  ensureLocalDirectories,
  pythonEnvironmentHint,
  resolveLocalDataDir,
  resolvePythonPath,
  resolveWorkerCommand,
  workerScriptPath,
};
