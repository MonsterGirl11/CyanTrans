'use strict';

const { execFile } = require('node:child_process');

const SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$point = New-Object System.Windows.Point([double]$env:CYAN_X, [double]$env:CYAN_Y)
$element = [System.Windows.Automation.AutomationElement]::FromPoint($point)
if ($null -eq $element) { [Console]::Out.Write(''); exit }
$name = $element.Current.Name
if (-not $name) { $name = $element.Current.ItemStatus }
if (-not $name) { [Console]::Out.Write(''); exit }
$name = $name -replace "[\r\n\t]+", " "
$name = $name.Trim()
if ($name.Length -gt 220) { $name = $name.Substring(0, 220) }
[Console]::Out.Write($name)
`;

/**
 * Reads the text of the UI element under a screen point without clicking or
 * stealing focus, via Windows UI Automation. Returns null on any failure so
 * hover translation degrades silently.
 */
function queryTextAtPoint(x, y, { timeoutMs = 1500 } = {}) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve(null);
      return;
    }
    const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
    const env = {
      ...process.env,
      CYAN_X: String(Number(x) || 0),
      CYAN_Y: String(Number(y) || 0),
    };
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: timeoutMs, env, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        const text = String(stdout || '').replace(/\u0000/gu, '').trim();
        resolve(text || null);
      },
    );
  });
}

module.exports = { queryTextAtPoint };
