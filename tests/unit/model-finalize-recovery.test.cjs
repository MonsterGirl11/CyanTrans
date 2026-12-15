'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('model finalize retries rename and falls back to copy', () => {
  const manager = read('src/main/agent/model-manager.cjs');
  assert.match(manager, /async function moveFileWithRetry/u);
  assert.match(manager, /RETRYABLE_MOVE_CODES/u);
  assert.match(manager, /EPERM/u);
  assert.match(manager, /fs\.promises\.copyFile\(source, destination\)/u);
  assert.match(manager, /await moveFileWithRetry\(partPath, destination\)/u);
  assert.doesNotMatch(manager, /fs\.renameSync\(partPath, destination\)/u);
  assert.match(manager, /MODEL_FINALIZE_FAILED/u);
  assert.match(manager, /“从本地导入核心组件”选择该文件/u);
});

test('part files are importable without a rename step', () => {
  const manager = read('src/main/agent/model-manager.cjs');
  const main = read('src/main/main.cjs');
  assert.match(manager, /\\.\(gguf\|part\)\$/u);
  assert.match(manager, /await fs\.promises\.copyFile\(source, destination\)/u);
  assert.doesNotMatch(manager, /copyFileSync\(source, `\$\{destination\}\.tmp`\)/u);
  assert.match(main, /extensions: \['part'\]/u);
});

test('moveFileWithRetry actually moves a file', async () => {
  const { _moveFileWithRetry } = require('../../src/main/agent/model-manager.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyan-move-'));
  const source = path.join(dir, 'model.gguf.part');
  const destination = path.join(dir, 'model.gguf');
  fs.writeFileSync(source, Buffer.alloc(1024, 7));
  await _moveFileWithRetry(source, destination);
  assert.ok(fs.existsSync(destination));
  assert.ok(!fs.existsSync(source));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('speech core download remains part of the model guide', () => {
  const main = read('src/main/main.cjs');
  const html = read('src/renderer/settings/settings.html');
  assert.match(main, /whisper:download/u);
  assert.match(html, /id="whisper-download"/u);
});
