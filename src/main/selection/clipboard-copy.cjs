'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

const COPY_SETTLE_MS = 180;

const WINDOWS_HELPER = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class CyanTransKeys {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  public static void Copy() {
    keybd_event(0x11, 0, 0, UIntPtr.Zero);
    keybd_event(0x43, 0, 0, UIntPtr.Zero);
    keybd_event(0x43, 0, 2, UIntPtr.Zero);
    keybd_event(0x11, 0, 2, UIntPtr.Zero);
  }
}
"@
[Console]::Out.WriteLine('ready')
[Console]::Out.Flush()
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line -eq 'copy') {
    try {
      [CyanTransKeys]::Copy()
      Start-Sleep -Milliseconds 40
      [Console]::Out.WriteLine('ok')
    } catch {
      [Console]::Out.WriteLine('error')
    }
    [Console]::Out.Flush()
  } elseif ($line -eq 'quit') {
    break
  }
}
`;

class ClipboardCopyHelper {
  constructor({ dataDir, platform = process.platform, logger = console } = {}) {
    this.dataDir = dataDir;
    this.platform = platform;
    this.logger = logger;
    this.child = null;
    this.startPromise = null;
    this.ready = false;
    this.buffer = '';
    this.pending = null;
    this.queue = Promise.resolve();
  }

  async _startWindows() {
    const tmpDir = path.join(this.dataDir, 'tmp');
    fs.mkdirSync(tmpDir, { recursive: true });
    const scriptPath = path.join(tmpDir, 'selection-copy.ps1');
    fs.writeFileSync(scriptPath, WINDOWS_HELPER, 'utf8');
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    this.child = child;
    child.stdin.on?.('error', (error) => {
      if (error?.code === 'EPIPE') return;
      this.logger?.warn?.(`[cyantrans selection] copy helper stdin: ${error?.message}`);
    });
    child.stdout.on('error', (error) => {
      if (error?.code === 'EPIPE') return;
      this.logger?.warn?.(`[cyantrans selection] copy helper stdout: ${error?.message}`);
    });
    child.stderr.on('error', (error) => {
      if (error?.code === 'EPIPE') return;
      this.logger?.warn?.(`[cyantrans selection] copy helper stderr: ${error?.message}`);
    });
    child.stderr.on('data', (chunk) => {
      const text = String(chunk || '').trim();
      if (text) this.logger?.warn?.(`[cyantrans selection] copy helper: ${text}`);
    });
    child.on('exit', () => {
      this.ready = false;
      this.child = null;
      this.startPromise = null;
      if (this.pending) {
        this.pending.reject(new Error('系统复制助手已退出。'));
        this.pending = null;
      }
    });
    child.stdout.on('data', (chunk) => {
      this.buffer += String(chunk || '');
      const lines = this.buffer.split(/\r?\n/u);
      this.buffer = lines.pop() || '';
      for (const line of lines) {
        const text = line.trim();
        if (text === 'ready') {
          this.ready = true;
          this._resolveStart();
        } else if (text === 'ok') {
          this._resolvePending();
        } else if (text === 'error') {
          this._rejectPending(new Error('模拟复制失败。'));
        }
      }
    });
    child.on('error', (error) => {
      this._rejectStart(error);
      this._rejectPending(error);
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._rejectStart(new Error('系统复制助手启动超时。'));
        try {
          child.kill();
        } catch {
          // Already gone.
        }
      }, 8000);
      timer.unref?.();
      this.startResolve = () => {
        clearTimeout(timer);
        resolve();
      };
      this.startReject = (error) => {
        clearTimeout(timer);
        reject(error);
      };
    });
  }

  _resolveStart() {
    const resolve = this.startResolve;
    this.startResolve = null;
    this.startReject = null;
    if (resolve) resolve();
  }

  _rejectStart(error) {
    const reject = this.startReject;
    this.startResolve = null;
    this.startReject = null;
    if (reject) reject(error);
  }

  _resolvePending() {
    const pending = this.pending;
    this.pending = null;
    if (pending) pending.resolve();
  }

  _rejectPending(error) {
    const pending = this.pending;
    this.pending = null;
    if (pending) pending.reject(error);
  }

  async _start() {
    if (this.ready) return;
    if (this.startPromise) return this.startPromise;
    if (this.platform === 'win32') {
      this.startPromise = this._startWindows().catch((error) => {
        this.startPromise = null;
        throw error;
      });
      return this.startPromise;
    }
    // macOS/Linux use their native automation command per copy; no persistent
    // helper is needed.
    this.ready = true;
  }

  async _copyWindows() {
    await this._start();
    if (!this.child) throw new Error('系统复制助手未运行。');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = null;
        reject(new Error('模拟复制超时。'));
      }, 2000);
      timer.unref?.();
      this.pending = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      this.child.stdin.write('copy\n', 'utf8');
    });
  }

  async _copyMac() {
    await new Promise((resolve, reject) => {
      execFile(
        'osascript',
        ['-e', 'tell application "System Events" to keystroke "c" using command down'],
        { timeout: 2500 },
        (error) => (error ? reject(error) : resolve()),
      );
    });
  }

  async _copyLinux() {
    await new Promise((resolve, reject) => {
      execFile('xdotool', ['key', 'ctrl+c'], { timeout: 2000 }, (error) =>
        error ? reject(error) : resolve(),
      );
    });
  }

  copy() {
    const task = this.queue.then(async () => {
      if (this.platform === 'win32') await this._copyWindows();
      else if (this.platform === 'darwin') await this._copyMac();
      else await this._copyLinux();
      // Let the foreground application finish writing the clipboard.
      await new Promise((resolve) => setTimeout(resolve, COPY_SETTLE_MS));
    });
    this.queue = task.catch(() => {});
    return task;
  }

  close() {
    try {
      this.child?.stdin?.write('quit\n');
      this.child?.stdin?.end();
      this.child?.kill();
    } catch {
      // Already closed.
    }
    this.child = null;
    this.ready = false;
    this.startPromise = null;
  }
}

module.exports = { ClipboardCopyHelper, COPY_SETTLE_MS };
