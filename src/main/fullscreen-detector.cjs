'use strict';

const { spawn } = require('node:child_process');

const WINDOWS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class CyanFullscreen {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
$own = [uint32]$env:CYAN_APP_PID
while ($true) {
  $handle = [CyanFullscreen]::GetForegroundWindow()
  if ($handle -eq [IntPtr]::Zero) {
    Write-Output '0'
    [Console]::Out.Flush()
    Start-Sleep -Milliseconds 1200
    continue
  }
  $processId = [uint32]0
  [CyanFullscreen]::GetWindowThreadProcessId($handle, [ref]$processId) | Out-Null
  if ($own -gt 0 -and $processId -eq $own) {
    Write-Output '0'
  } else {
    $rect = New-Object CyanFullscreen+RECT
    [CyanFullscreen]::GetWindowRect($handle, [ref]$rect) | Out-Null
    $screen = [System.Windows.Forms.Screen]::FromHandle($handle).Bounds
    $width = $rect.Right - $rect.Left
    $height = $rect.Bottom - $rect.Top
    $full = ($width -ge [Math]::Floor($screen.Width * 0.9)) -and
            ($height -ge [Math]::Floor($screen.Height * 0.9)) -and
            ($rect.Left -le ($screen.Left + 2)) -and
            ($rect.Top -le ($screen.Top + 2)) -and
            ($rect.Right -ge ($screen.Right - 2)) -and
            ($rect.Bottom -ge ($screen.Bottom - 2))
    Write-Output $(if ($full) { '1' } else { '0' })
  }
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 1200
}
`;

/**
 * Windows foreground-window fullscreen detector.
 *
 * Electron's screen/BrowserWindow APIs only describe our own windows, so a
 * small persistent PowerShell probe reads the foreground window rectangle.
 * It exits silently on platforms without PowerShell; the renderer then simply
 * keeps its normal presentation.
 */
class FullscreenDetector {
  constructor({ onChange, logger = console, intervalMs = 1200 } = {}) {
    this.onChange = typeof onChange === 'function' ? onChange : () => {};
    this.logger = logger;
    this.intervalMs = intervalMs;
    this.child = null;
    this.buffer = '';
    this.last = false;
    this.stopped = false;
  }

  start() {
    if (process.platform !== 'win32' || this.child || this.stopped) return false;
    const script = WINDOWS_SCRIPT.replace(
      'Start-Sleep -Milliseconds 1200',
      `Start-Sleep -Milliseconds ${Math.max(500, Math.min(5000, Number(this.intervalMs) || 1200))}`,
    );
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    try {
      this.child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        {
          windowsHide: true,
          env: { ...process.env, CYAN_APP_PID: String(process.pid) },
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      );
    } catch (error) {
      this.logger?.warn?.(`[青译] fullscreen detector unavailable: ${error.message}`);
      this.child = null;
      return false;
    }
    this.child.stdout?.setEncoding('utf8');
    this.child.stdout?.on('data', (chunk) => this._consume(chunk));
    this.child.stdout?.on('error', (error) => {
      if (error?.code === 'EPIPE') return;
      this.logger?.warn?.(`[青译] fullscreen detector stdout error: ${error?.message}`);
    });
    this.child.stdin?.on('error', (error) => {
      if (error?.code === 'EPIPE') return;
      this.logger?.warn?.(`[青译] fullscreen detector stdin error: ${error?.message}`);
    });
    this.child.on('error', (error) => {
      this.logger?.warn?.(`[青译] fullscreen detector error: ${error.message}`);
    });
    this.child.on('close', () => {
      this.child = null;
    });
    return true;
  }

  _consume(chunk) {
    this.buffer += String(chunk || '');
    const lines = this.buffer.split(/\r?\n/u);
    this.buffer = lines.pop() || '';
    for (const line of lines) {
      const value = line.trim();
      if (value !== '0' && value !== '1') continue;
      const fullscreen = value === '1';
      if (fullscreen === this.last) continue;
      this.last = fullscreen;
      this.onChange(fullscreen);
    }
  }

  stop() {
    this.stopped = true;
    if (!this.child) return;
    try {
      this.child.kill();
    } catch {
      // Already gone.
    }
    this.child = null;
  }
}

module.exports = { FullscreenDetector };
