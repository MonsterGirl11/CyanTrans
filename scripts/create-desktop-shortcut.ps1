#requires -version 5.1
<#
    Recreate the "青译" desktop shortcut.

    This script is provided for the user to run manually. It is intentionally
    NOT executed by the app or by the automated overnight checks, because the
    overnight rules prohibit touching the desktop or other user directories.

    Usage:
        powershell -ExecutionPolicy Bypass -File .\scripts\create-desktop-shortcut.ps1
#>
[CmdletBinding()]
param(
    [string]$ShortcutName = '青译'
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$exePath = Join-Path $projectRoot 'release\win-unpacked\CyanTrans.exe'
$iconPath = Join-Path $projectRoot 'assets\app-icon.ico'

if (-not (Test-Path -LiteralPath $exePath)) {
    throw "Packaged executable not found: $exePath`nRun 'npm run build:win' first."
}
if (-not (Test-Path -LiteralPath $iconPath)) {
    throw "Icon not found: $iconPath"
}

$desktop = [Environment]::GetFolderPath('Desktop')
if (-not $desktop -or -not (Test-Path -LiteralPath $desktop)) {
    throw 'Could not locate the current user Desktop folder.'
}

$shortcutPath = Join-Path $desktop "$ShortcutName.lnk"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $exePath
$shortcut.Arguments = '--no-sandbox --disable-gpu'
# The .cmd launcher sets FUYI_USER_DATA_DIR before starting Electron.
$shortcut.WorkingDirectory = (Split-Path $exePath)
$shortcut.IconLocation = "$exePath,0"
$shortcut.Description = '青译 CyanTrans · 实时语音/媒体翻译字幕'
$shortcut.WindowStyle = 7
$shortcut.Save()

Write-Host "Shortcut created: $shortcutPath"
Write-Host "Target: $exePath"
Write-Host "App:    $projectRoot"


