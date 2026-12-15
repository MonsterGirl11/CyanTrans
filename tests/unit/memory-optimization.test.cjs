'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('LLM loads on demand and releases after idle', () => {
  const agent = read('src/main/agent/agent-service.cjs');
  const main = read('src/main/main.cjs');
  assert.match(agent, /IDLE_RELEASE_MS = 5 \* 60 \* 1000/u);
  assert.match(agent, /async release\(\)/u);
  assert.match(agent, /busyCount/u);
  assert.match(agent, /_scheduleIdleRelease/u);
  assert.match(agent, /memoryEstimateMB/u);
  assert.doesNotMatch(main, /agent warm failed/u);
  assert.match(main, /Lazy loading/u);
});

test('hiding the overlay or closing the panel unloads the model', () => {
  const main = read('src/main/main.cjs');
  assert.match(main, /overlayWindow\.hide\(\);[\s\S]*?agentService\?\.release\(\)/u);
  assert.match(main, /if \(hidden\) void agentService\?\.release\(\)/u);
  assert.match(main, /before-quit['"]?,[\s\S]*?agentService\?\.release\(\)/u);
  assert.match(main, /handle\('memory:usage'/u);
});

test('particles pause when minimized or fullscreen video is playing', () => {
  const js = read('src/renderer/settings/settings.js');
  const main = read('src/main/main.cjs');
  const preload = read('src/preload/app-preload.cjs');
  assert.match(js, /auroraFullscreen/u);
  assert.match(js, /auroraMinimized/u);
  assert.match(js, /hidden \|\| auroraFullscreen \|\| auroraMinimized/u);
  assert.match(main, /window:minimized/u);
  assert.match(preload, /\['windowMinimized', 'window:minimized'\]/u);
});

test('quantized GGUF only; fp16 imports rejected', () => {
  const manager = read('src/main/agent/model-manager.cjs');
  assert.match(manager, /quantized: true/u);
  assert.match(manager, /fp16\|f16\|bf16\|f32/u);
  assert.match(manager, /仅支持量化版 \(Q4\) 组件文件/u);
  assert.match(manager, /q4_k_m\.gguf/u);
});

test('packaging compresses and strips foreign platform binaries', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.build.compression, 'maximum');
  const files = pkg.build.files.join('\n');
  assert.match(files, /!\*\*\/\*\.dylib/u);
  assert.match(files, /!\*\*\/\*\.so/u);
  assert.match(files, /!\*\*\/\*\.map/u);
});

test('resource usage is shown in the footer and about modal', () => {
  const html = read('src/renderer/settings/settings.html');
  const js = read('src/renderer/settings/settings.js');
  assert.match(html, /id="memory-foot"/u);
  assert.match(html, /id="about-memory"/u);
  assert.match(js, /function updateMemoryDisplay/u);
  assert.match(js, /AI 运行中/u);
  assert.match(js, /getMemoryUsage/u);
});
