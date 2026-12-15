#!/usr/bin/env node
'use strict';

/**
 * Cross-platform Electron launcher.
 *
 * The DSH runtime exports ELECTRON_RUN_AS_NODE=1 for its own tooling. If that
 * variable leaks into a normal launch, Electron starts as a plain Node process
 * and never creates a window. Strip it here so `npm start` is predictable.
 */
const { spawn } = require('node:child_process');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const electronPath = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

// Unpackaged runs keep profile data beside the project. The default AppData
// location can be non-writable on locked-down Windows accounts and then
// Electron exits before any app window is created.
if (!env.FUYI_USER_DATA_DIR && !process.argv.some((arg) => arg.startsWith('--smoke='))) {
  env.FUYI_USER_DATA_DIR = path.join(projectRoot, '.user-data');
}

const launchArgs = [projectRoot, ...process.argv.slice(2)];
if (process.platform === 'win32') {
  // Electron's GPU/sandbox startup can fail on locked-down Windows accounts.
  // The app is local and still uses contextIsolation/sandbox for renderers.
  if (!launchArgs.includes('--no-sandbox')) launchArgs.push('--no-sandbox');
  if (!launchArgs.includes('--disable-gpu')) launchArgs.push('--disable-gpu');
}

const child = spawn(electronPath, launchArgs, {
  cwd: projectRoot,
  env,
  stdio: 'inherit',
  windowsHide: false,
});

child.on('error', (error) => {
  console.error(`[fuyi] failed to launch Electron: ${error.message}`);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});

