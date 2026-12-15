'use strict';

const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');

const {
  REPO_ROOT,
  buildLocalPaths,
  buildWorkerEnv,
  bundledWorkerMissingHint,
  pythonEnvironmentHint,
  resolvePythonPath,
  resolveWorkerCommand,
  workerScriptPath,
} = require('./paths.cjs');

const DEFAULT_START_TIMEOUT_MS = 25000;
const DEFAULT_REQUEST_TIMEOUT_MS = 30000;
const MAX_LINE_BYTES = 8 * 1024 * 1024;

class WorkerProtocolError extends Error {
  constructor(message, { code = 'worker_protocol_error', details } = {}) {
    super(message);
    this.name = 'WorkerProtocolError';
    this.code = code;
    this.details = details || {};
    this.retryable = true;
  }
}

class WorkerRequestError extends Error {
  constructor(message, { code = 'worker_error', details, retryable = true, remediation } = {}) {
    super(message);
    this.name = 'WorkerRequestError';
    this.code = code;
    this.details = details || {};
    this.retryable = retryable;
    this.remediation = remediation || null;
  }
}

/**
 * Decode UTF-8 JSON-lines without corrupting characters that straddle chunks.
 */
class JsonLineDecoder {
  constructor({ maxBufferBytes = MAX_LINE_BYTES } = {}) {
    this.maxBufferBytes = maxBufferBytes;
    this.decoder = new StringDecoder('utf8');
    this.buffer = '';
  }

  push(chunk) {
    this.buffer += this.decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    if (Buffer.byteLength(this.buffer, 'utf8') > this.maxBufferBytes) {
      this.buffer = '';
      throw new WorkerProtocolError('本地 worker 输出单行过大，已丢弃。', {
        code: 'worker_line_too_large',
      });
    }
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    return lines.map((line) => line.replace(/\r$/u, '')).filter((line) => line.trim());
  }

  flush() {
    this.buffer += this.decoder.end();
    const line = this.buffer.trim();
    this.buffer = '';
    return line ? [line] : [];
  }
}

/**
 * Owns one Python worker process and its JSON-lines protocol.
 *
 * The client is provider-agnostic: both the live speech translator and the
 * short-lived pack manager use it. Failures never fall back to OpenAI; they
 * surface as WorkerRequestError with a user-readable Chinese message.
 */
class LocalWorkerClient extends EventEmitter {
  constructor({
    pythonPath,
    executablePath,
    scriptPath = workerScriptPath(),
    cwd = REPO_ROOT,
    dataDir,
    env,
    spawnImpl = spawn,
    logger = console,
    startTimeoutMs = DEFAULT_START_TIMEOUT_MS,
    defaultTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    label = 'local-worker',
  } = {}) {
    super();
    this.workerCommand = resolveWorkerCommand({
      pythonPath,
      executablePath,
      root: cwd,
    });
    this.pythonPath = this.workerCommand.command;
    this.scriptPath = this.workerCommand.bundled ? null : scriptPath;
    this.cwd = cwd;
    this.dataDir = dataDir;
    this.env = env || buildWorkerEnv({ dataDir });
    this.spawnImpl = spawnImpl;
    this.logger = logger || console;
    this.startTimeoutMs = Math.max(1000, Number(startTimeoutMs) || DEFAULT_START_TIMEOUT_MS);
    this.defaultTimeoutMs = Math.max(1000, Number(defaultTimeoutMs) || DEFAULT_REQUEST_TIMEOUT_MS);
    this.label = label;

    this.child = null;
    this.ready = false;
    this.info = null;
    this.closing = false;
    this.exited = false;
    this.stderrTail = [];
    this.spawnedAt = 0;
    this.lastExit = null;
    this.seq = 0;
    this.pending = new Map();
    this.decoder = new JsonLineDecoder();
    this._startPromise = null;
    this._startResolve = null;
    this._startReject = null;
    this._startTimer = null;
    this._closePromise = null;
  }

  get started() {
    return Boolean(this.child) && !this.exited;
  }

  start() {
    if (this.ready) return Promise.resolve(this.info || {});
    if (this._startPromise) return this._startPromise;

    this._startPromise = new Promise((resolve, reject) => {
      this._startResolve = resolve;
      this._startReject = reject;
    });

    let child;
    try {
      child = this.spawnImpl(this.workerCommand.command, this.workerCommand.args, {
        cwd: this.cwd,
        env: this.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
      });
    } catch (error) {
      this._rejectStart(this._spawnError(error));
      return this._startPromise;
    }

    if (!child || !child.stdin || !child.stdout || !child.stderr) {
      this._rejectStart(
        new WorkerRequestError('无法启动本地 Python worker（子进程句柄不完整）。', {
          code: 'worker_spawn_failed',
        }),
      );
      return this._startPromise;
    }

    this.child = child;
    this.exited = false;
    this.ready = false;
    this.stderrTail = [];
    this.spawnedAt = Date.now();

    child.stdout.on('data', (chunk) => this._handleStdout(chunk));
    child.stderr.on('data', (chunk) => this._handleStderr(chunk));
    child.stdout.on('error', (error) => {
      if (error?.code === 'EPIPE') return;
      this._failAll(this._ioError(error));
    });
    child.stderr.on('error', (error) => {
      if (error?.code === 'EPIPE') return;
      this._failAll(this._ioError(error));
    });
    child.stdin.on?.('error', (error) => {
      if (error?.code === 'EPIPE') return;
      this._failAll(this._ioError(error));
    });
    child.on('error', (error) => this._handleSpawnError(error));
    child.on('exit', (code, signal) => this._handleExit(code, signal));

    this._startTimer = setTimeout(() => {
      this._startTimer = null;
      const tail = this.stderrTail.slice(-3).join(' | ');
      const error = new WorkerRequestError(
        `Cyan 本地引擎启动超时（${this.startTimeoutMs}ms）：${this.workerCommand.command}` +
          (tail ? `。最后输出：${tail}` : '。'),
        {
          code: 'worker_start_timeout',
          details: {
            command: this.workerCommand.command,
            bundled: this.workerCommand.bundled,
            stderr: this.stderrTail.slice(-8),
          },
        },
      );
      this.logger?.error?.(
        `[cyantrans local] ${this.label} start timeout: ${this.workerCommand.command}`,
      );
      this._rejectStart(error);
      this.kill();
    }, this.startTimeoutMs);
    this._startTimer.unref?.();

    return this._startPromise;
  }

  request(command, params = {}, { timeoutMs, onProgress, resetTimeoutOnProgress = true } = {}) {
    const id = String(++this.seq);
    const timeout = Math.max(500, Number(timeoutMs) || this.defaultTimeoutMs);

    return (async () => {
      await this.start();
      if (!this.child || this.exited || this.closing) {
        throw new WorkerRequestError('本地 Python worker 未运行。', {
          code: 'worker_not_running',
        });
      }

      return new Promise((resolve, reject) => {
        const entry = {
          id,
          command,
          resolve,
          reject,
          onProgress: typeof onProgress === 'function' ? onProgress : null,
          timer: null,
        };

        const armTimer = () => {
          if (entry.timer) clearTimeout(entry.timer);
          entry.timer = setTimeout(() => {
            this.pending.delete(id);
            reject(
              new WorkerRequestError(
                `本地 worker 在 ${timeout}ms 内未响应（${command}）。`,
                { code: 'worker_timeout', details: { command, timeoutMs: timeout } },
              ),
            );
          }, timeout);
          entry.timer.unref?.();
        };

        entry.armTimer = armTimer;
        armTimer();
        this.pending.set(id, entry);

        try {
          this._write({ id, command, params: params || {} });
        } catch (error) {
          clearTimeout(entry.timer);
          this.pending.delete(id);
          reject(this._ioError(error));
        }
      });
    })();
  }

  _write(payload) {
    const stdin = this.child?.stdin;
    if (!stdin || !stdin.writable) {
      throw new Error('worker stdin is not writable');
    }
    stdin.write(`${JSON.stringify(payload)}\n`, 'utf8');
  }

  _handleStdout(chunk) {
    let lines;
    try {
      lines = this.decoder.push(chunk);
    } catch (error) {
      this._failAll(error);
      this.kill();
      return;
    }
    for (const line of lines) {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        this.logger?.warn?.(`[cyantrans] ${this.label}: ignored malformed line`);
        continue;
      }
      if (message && typeof message === 'object') this._handleMessage(message);
    }
  }

  _handleMessage(message) {
    const type = message.type;
    if (type === 'ready') {
      this.ready = true;
      this.info = message;
      this._clearStartTimer();
      const resolve = this._startResolve;
      this._startResolve = null;
      this._startReject = null;
      if (resolve) resolve(message);
      this.emit('ready', message);
      return;
    }

    if (type === 'result') {
      const entry = this.pending.get(String(message.id));
      if (!entry) return;
      this.pending.delete(entry.id);
      clearTimeout(entry.timer);
      if (message.ok) {
        entry.resolve(message.result);
      } else {
        const payload = message.error && typeof message.error === 'object' ? message.error : {};
        entry.reject(
          new WorkerRequestError(
            String(payload.message || '本地 worker 请求失败。'),
            {
              code: String(payload.code || 'worker_error'),
              details: payload.details,
              retryable: payload.retryable !== false,
            },
          ),
        );
      }
      return;
    }

    if (type === 'progress') {
      const entry = this.pending.get(String(message.id));
      if (!entry) return;
      if (entry.onProgress) {
        try {
          entry.onProgress(message);
        } catch (error) {
          this.logger?.warn?.(`[cyantrans] ${this.label}: progress handler failed: ${error.message}`);
        }
      }
      this.emit('progress', message);
      if (entry.armTimer) entry.armTimer();
    }
  }

  _handleStderr(chunk) {
    const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    for (const line of text.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      this.stderrTail.push(trimmed);
      if (this.stderrTail.length > 20) this.stderrTail.shift();
      this.emit('stderr', trimmed);
    }
  }

  _spawnError(error) {
    if (error?.code === 'ENOENT') {
      if (this.workerCommand.bundled) {
        return new WorkerRequestError(
          bundledWorkerMissingHint(this.workerCommand.command),
          {
            code: 'worker_missing',
            remediation: 'reinstall',
            details: { worker: this.workerCommand.command, bundled: true },
          },
        );
      }
      return new WorkerRequestError(pythonEnvironmentHint(), {
        code: 'python_missing',
        details: { worker: this.workerCommand.command },
      });
    }
    return this._ioError(error);
  }

  _ioError(error) {
    return new WorkerRequestError(`本地 Python worker 通信失败：${error?.message || error}`, {
      code: 'worker_io_error',
      details: { cause: String(error?.message || error) },
    });
  }

  _handleSpawnError(error) {
    const normalized = this._spawnError(error);
    this.logger?.error?.(
      `[cyantrans local] ${this.label} spawn failed (${this.workerCommand.command}): ${normalized.message}`,
    );
    this._rejectStart(normalized);
    this._failAll(normalized);
    this.emit('workerError', normalized);
  }

  _handleExit(code, signal) {
    const wasReady = this.ready;
    const lifetimeMs = this.spawnedAt ? Date.now() - this.spawnedAt : 0;
    this.ready = false;
    this.exited = true;
    this._clearStartTimer();

    const stderrTail = this.stderrTail.slice(-8);
    const detail = stderrTail.slice(-4).join(' | ');
    const missingRuntime =
      code === 3221225781 ||
      code === -1073741515 ||
      /VCRUNTIME|MSVCP|api-ms-win|DLL load failed|ModuleNotFoundError|ImportError/iu.test(detail);
    const error = new WorkerRequestError(
      `本地引擎进程已退出（${signal ? `signal ${signal}` : `code ${code}`}）${
        detail ? `：${detail}` : ''
      }`,
      {
        code: 'worker_exited',
        remediation: missingRuntime ? 'vc_redist' : 'repair',
        details: {
          code,
          signal,
          lifetimeMs,
          command: this.workerCommand.command,
          bundled: this.workerCommand.bundled,
          stderr: stderrTail,
        },
      },
    );
    this.lastExit = {
      code,
      signal,
      wasReady,
      lifetimeMs,
      stderr: stderrTail,
      command: this.workerCommand.command,
    };

    if (!wasReady) {
      // Fail fast with the real child-process error instead of hanging on the
      // start promise until the timeout expires.
      this.logger?.error?.(
        `[cyantrans local] ${this.label} exited before ready after ${lifetimeMs}ms ` +
          `(code=${code} signal=${signal}): ${detail || 'no stderr output'}`,
      );
      this.emit('crash', this.lastExit);
    }

    if (this._startReject) this._rejectStart(error);
    this._failAll(error);
    this.emit('exit', {
      code,
      signal,
      wasReady,
      lifetimeMs,
      stderr: stderrTail,
      remediation: error.remediation,
    });
  }

  _rejectStart(error) {
    this._clearStartTimer();
    const reject = this._startReject;
    this._startResolve = null;
    this._startReject = null;
    this.ready = false;
    if (reject) reject(error);
  }

  _clearStartTimer() {
    if (this._startTimer) clearTimeout(this._startTimer);
    this._startTimer = null;
  }

  _failAll(error) {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
  }

  async close({ timeoutMs = 1500 } = {}) {
    if (this._closePromise) return this._closePromise;
    const child = this.child;
    if (!child || this.exited) {
      this.ready = false;
      this._rejectStart(
        new WorkerRequestError('翻译会话已停止。', { code: 'worker_closed' }),
      );
      return;
    }

    this._closePromise = (async () => {
      this.closing = true;
      this.ready = false;
      this._failAll(new WorkerRequestError('本地 worker 已关闭。', { code: 'worker_closed' }));

      const exited = new Promise((resolve) => {
        if (this.exited) {
          resolve();
          return;
        }
        child.once('exit', () => resolve());
      });

      if (child.stdin?.writable) {
        try {
          child.stdin.write(
            `${JSON.stringify({ id: `close-${Date.now()}`, command: 'shutdown', params: {} })}\n`,
            'utf8',
          );
          child.stdin.end();
        } catch {
          // Killing below is still safe.
        }
      }

      const timer = setTimeout(() => {
        this.kill();
      }, Math.max(200, timeoutMs));
      timer.unref?.();
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, timeoutMs + 250))]);
      clearTimeout(timer);
      if (!this.exited) this.kill();
      this.closing = false;
    })();

    return this._closePromise;
  }

  kill() {
    const child = this.child;
    if (!child) return;
    try {
      child.kill();
    } catch {
      // Already gone.
    }
  }
}

module.exports = {
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_START_TIMEOUT_MS,
  JsonLineDecoder,
  LocalWorkerClient,
  WorkerProtocolError,
  WorkerRequestError,
  buildLocalPaths,
};
