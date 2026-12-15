# Create/install the workspace-local Python environment for CyanTrans offline mode.
#
# Network access is required for the pip install step; the app itself never
# downloads language packs or Whisper models automatically at runtime.
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\local\setup-local.ps1
#   powershell -ExecutionPolicy Bypass -File .\scripts\local\setup-local.ps1 -SkipInstall
#
param(
  [switch]$SkipInstall
)

$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$env:PYTHONUTF8 = "1"
$env:PYTHONIOENCODING = "utf-8"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$venv = Join-Path $root ".venv"
$python = Join-Path $venv "Scripts\python.exe"

if (-not (Test-Path $python)) {
  Write-Host "[fuyi] creating virtual environment at $venv"
  $basePython = Get-Command python -ErrorAction SilentlyContinue
  if (-not $basePython) {
    throw "Python 3.10+ was not found on PATH. Install Python first, then re-run this script."
  }
  & $basePython.Source -m venv $venv
  if ($LASTEXITCODE -ne 0) { throw "python -m venv failed" }
}

if (-not $SkipInstall) {
  Write-Host "[fuyi] installing scripts/local/requirements.txt (network required; Whisper only)"
  $uv = Get-Command uv -ErrorAction SilentlyContinue
  if ($uv) {
    # Prefer uv when available: it can provision a venv without ensurepip and
    # install the same requirements into the workspace-local environment.
    & $uv.Source pip install --python $python -r (Join-Path $PSScriptRoot "requirements.txt")
  } else {
    & $python -m ensurepip --upgrade
    & $python -m pip install --upgrade pip
    & $python -m pip install -r (Join-Path $PSScriptRoot "requirements.txt")
  }
  if ($LASTEXITCODE -ne 0) { throw "Python dependency install failed" }
}

Write-Host "[fuyi] checking workspace-local offline layout"
& $python (Join-Path $PSScriptRoot "setup_local.py")
if ($LASTEXITCODE -ne 0) { throw "setup_local.py failed" }

Write-Host ""
Write-Host "Manual Whisper model placement:"
Write-Host "  Whisper .pt : $root\local-data\models\whisper\  (tiny.pt, base.pt, ...)"
Write-Host "Whisper is not bundled. The Qwen translation model is downloaded separately into your user profile."
