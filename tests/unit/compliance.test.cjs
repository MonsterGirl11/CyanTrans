'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

function filesUnder(directory) {
  const output = [];
  if (!fs.existsSync(directory)) return output;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) output.push(...filesUnder(full));
    else output.push(full);
  }
  return output;
}

test('repository and packaged app contain no model weights', () => {
  const roots = [
    'src',
    'assets',
    'scripts',
    'local-data',
    path.join('release', 'win-unpacked', 'resources', 'app'),
  ];
  const weights = roots
    .flatMap((relative) => filesUnder(path.join(ROOT, relative)))
    .filter((file) => /\.(gguf|pt|pth|safetensors)$/iu.test(file));
  assert.deepEqual(weights, []);
});

test('installer file list excludes local model directories', () => {
  const pkg = JSON.parse(read('package.json'));
  const files = pkg.build.files.join('\n');
  assert.doesNotMatch(files, /local-data\/models|\.gguf|models\/agent/iu);
});

test('settings surface contains the Cyan third-party model disclaimer', () => {
  const html = read('src/renderer/settings/settings.html');
  assert.match(html, /Cyan 智能引擎基于开源社区模型/u);
  assert.match(html, /Apache 2\.0/u);
  assert.match(html, /本地封装与定制/u);
  assert.match(html, /id="model-modal-download"/u);
  assert.match(html, /id="model-modal-import"/u);
  assert.match(html, /下载 Cyan 智能体核心组件/u);
  assert.match(html, /Cyan 智能引擎 · 极速版/u);
  assert.match(html, /name="model-tier" value="speed" checked/u);
  assert.match(html, /name="model-tier" value="quality"/u);
  assert.doesNotMatch(html, /Qwen|通义/u);
});

test('defaults to Cyan speed, offers Cyan deep, and keeps real backend files', () => {
  const agent = read('src/main/agent/agent-service.cjs');
  const manager = read('src/main/agent/model-manager.cjs');
  assert.match(agent, /qwen2\.5-1\.5b-instruct/iu);
  assert.doesNotMatch(agent, /hy-mt2|Hy-MT2/iu);
  assert.match(manager, /qwen2\.5-0\.5b-instruct-q4_0\.gguf/u);
  assert.match(manager, /428730208/u);
  assert.match(manager, /7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed/u);
  assert.match(manager, /qwen2\.5-1\.5b-instruct-q4_k_m\.gguf/u);
  assert.match(manager, /1117320736/u);
  assert.match(manager, /hf-mirror\.com\/Qwen\/Qwen2\.5-0\.5B-Instruct-GGUF/u);
  assert.match(manager, /Cyan 智能引擎 · 极速版/u);
  assert.match(manager, /Cyan 智能引擎 · 深度版/u);
  assert.match(manager, /displayFile: 'cyan-core\.gguf'/u);
  assert.match(manager, /AbortController/u);
  assert.match(manager, /Range: `bytes=\$\{offset\}-`/u);
  assert.match(manager, /\.part/u);
  assert.match(manager, /Apache 2\.0/u);
});

test('Argos service and fragmented language packs are removed', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'argos-service')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'bin', 'argos-service.exe')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src', 'main', 'local', 'pack-service.cjs')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'scripts', 'local', 'argos_pack_manager.py')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'scripts', 'local', 'local_translate.py')), false);
  const worker = read('scripts/local/local_worker.py');
  assert.doesNotMatch(worker, /argos_pack_manager|local_translate|argosAvailable/iu);
  assert.match(worker, /command == "transcribe"/u);
});

test('first-use model UI exposes direct download, manual page and local import', () => {
  const js = read('src/renderer/settings/settings.js');
  assert.match(js, /downloadAgentModel/u);
  assert.match(js, /importAgentModel/u);
  assert.match(js, /openAgentModelPage/u);
  assert.match(js, /agentModelStatus/u);
  assert.match(js, /正在加载 AI 引擎/u);
  assert.match(js, /warmAgentModel/u);
  assert.match(js, /setAgentModelTier/u);
});
