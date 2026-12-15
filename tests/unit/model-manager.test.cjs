'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const { _downloadAttempt } = require('../../src/main/agent/model-manager.cjs');

const ROOT = path.join(__dirname, '..', '..');
const TMP = path.join(ROOT, '.tmp-tests');
const PAYLOAD = Buffer.alloc(1024 * 1024, 7);
const SHA = crypto.createHash('sha256').update(PAYLOAD).digest('hex');

function tierFor(url) {
  return {
    id: 'test',
    expectedBytes: PAYLOAD.length,
    minBytes: 1,
    sha256: SHA,
    urls: [url],
  };
}

function createServer({ slow = false } = {}) {
  return http.createServer((req, res) => {
    const range = /bytes=(\d+)-/u.exec(String(req.headers.range || ''));
    const start = range ? Number(range[1]) : 0;
    const body = PAYLOAD.subarray(start);
    res.writeHead(range ? 206 : 200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': body.length,
      'Accept-Ranges': 'bytes',
      ...(range ? { 'Content-Range': `bytes ${start}-${PAYLOAD.length - 1}/${PAYLOAD.length}` } : {}),
    });
    if (!slow) {
      res.end(body);
      return;
    }
    let offset = 0;
    const timer = setInterval(() => {
      if (offset >= body.length) {
        clearInterval(timer);
        res.end();
        return;
      }
      res.write(body.subarray(offset, offset + 64 * 1024));
      offset += 64 * 1024;
    }, 30);
    req.on('close', () => clearInterval(timer));
  });
}

test('model download reports byte progress and verifies SHA-256', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  const dir = fs.mkdtempSync(path.join(TMP, 'model-'));
  const destination = path.join(dir, 'model.gguf');
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/model`;
  const updates = [];
  try {
    const result = await _downloadAttempt(tierFor(url), destination, {
      onProgress: (payload) => updates.push(payload),
    });
    assert.equal(result.bytes, PAYLOAD.length);
    assert.equal(fs.readFileSync(destination).length, PAYLOAD.length);
    assert.ok(updates.some((item) => item.phase === 'downloading' && item.bytes > 0));
    assert.ok(updates.some((item) => item.percent === 100));
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('model download resumes an existing .part with Range', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  const dir = fs.mkdtempSync(path.join(TMP, 'model-'));
  const destination = path.join(dir, 'model.gguf');
  fs.writeFileSync(`${destination}.part`, PAYLOAD.subarray(0, 300 * 1024));
  let observedRange = '';
  const server = http.createServer((req, res) => {
    observedRange = String(req.headers.range || '');
    const start = 300 * 1024;
    const body = PAYLOAD.subarray(start);
    res.writeHead(206, {
      'Content-Length': body.length,
      'Content-Range': `bytes ${start}-${PAYLOAD.length - 1}/${PAYLOAD.length}`,
    });
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/model`;
  try {
    await _downloadAttempt(tierFor(url), destination, {});
    assert.match(observedRange, /^bytes=307200-/u);
    assert.equal(fs.readFileSync(destination).length, PAYLOAD.length);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AbortController stops the stream and removes the partial file', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  const dir = fs.mkdtempSync(path.join(TMP, 'model-'));
  const destination = path.join(dir, 'model.gguf');
  await new Promise((resolve) => {
    const server = createServer({ slow: true });
    server.listen(0, '127.0.0.1', async () => {
      const url = `http://127.0.0.1:${server.address().port}/model`;
      const controller = new AbortController();
      const pending = _downloadAttempt(tierFor(url), destination, {
        signal: controller.signal,
        onProgress: (payload) => {
          if (payload.bytes > 0) controller.abort();
        },
      });
      await assert.rejects(pending, /取消/u);
      await new Promise((done) => setTimeout(done, 400));
      assert.equal(fs.existsSync(`${destination}.part`), false);
      server.close();
      fs.rmSync(dir, { recursive: true, force: true });
      resolve();
    });
  });
});
