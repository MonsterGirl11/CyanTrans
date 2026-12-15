'use strict';

const http = require('node:http');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { WebSocketServer } = require('ws');

const MOBILE_PAGE = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>青译 · 手机麦克风</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: flex; flex-direction: column; align-items: center;
    justify-content: center; gap: 18px; padding: 24px;
    font-family: -apple-system, "PingFang SC", "Microsoft YaHei UI", sans-serif;
    background: radial-gradient(90% 70% at 50% 0%, rgba(6, 182, 212, 0.14), transparent 60%), #060d18;
    color: #eafcff; user-select: none;
  }
  h1 { margin: 0; font-size: 18px; letter-spacing: 0.12em; }
  p.status { margin: 0; color: #8aa9b8; font-size: 12px; }
  .talk {
    width: 148px; height: 148px; border-radius: 50%; border: 1px solid rgba(103, 232, 249, 0.5);
    background: radial-gradient(circle at 32% 28%, #22d3ee, #064e63 62%, #04222d);
    color: #dffcff; font-size: 16px; font-weight: 700; cursor: pointer;
    box-shadow: 0 0 0 6px rgba(34, 211, 238, 0.1), 0 0 42px rgba(34, 211, 238, 0.35);
    touch-action: none;
  }
  .talk.recording {
    background: radial-gradient(circle at 32% 28%, #34d399, #065f46 62%, #052e22);
    box-shadow: 0 0 0 10px rgba(52, 211, 153, 0.12), 0 0 60px rgba(52, 211, 153, 0.5);
  }
  .caption {
    width: min(92vw, 560px); padding: 14px 18px; border-radius: 14px;
    background: rgba(8, 16, 27, 0.8); border: 1px solid rgba(34, 211, 238, 0.16);
    min-height: 46px; text-align: center;
  }
  .caption .source { color: rgba(163, 213, 232, 0.9); font-size: 13px; }
  .caption .translation { margin-top: 5px; color: #fff; font-size: 19px; font-weight: 700; }
  .hint { color: #5f7b90; font-size: 11px; }
</style>
</head>
<body>
  <h1>青译 · 无线麦克风</h1>
  <p class="status" id="status">正在连接电脑…</p>
  <button class="talk" id="talk" type="button">按住说话</button>
  <div class="caption" id="caption" hidden>
    <div class="source" id="source"></div>
    <div class="translation" id="translation"></div>
  </div>
  <p class="hint">按住按钮说话，松开结束；字幕会实时推送到这里。</p>
  <script>
    var ws = null;
    var statusEl = document.getElementById('status');
    var talk = document.getElementById('talk');
    var caption = document.getElementById('caption');
    var sourceEl = document.getElementById('source');
    var translationEl = document.getElementById('translation');
    var ctx = null;
    var processor = null;
    var recording = false;

    function setStatus(text) { statusEl.textContent = text; }

    function connect() {
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
      ws.binaryType = 'arraybuffer';
      ws.addEventListener('open', function () { setStatus('已连接电脑'); });
      ws.addEventListener('close', function () {
        setStatus('连接断开，正在重连…');
        setTimeout(connect, 1500);
      });
      ws.addEventListener('error', function () { setStatus('连接失败，正在重连…'); });
      ws.addEventListener('message', function (event) {
        try {
          var payload = JSON.parse(event.data);
          if (payload.type === 'caption') {
            caption.hidden = false;
            sourceEl.textContent = payload.source || '';
            translationEl.textContent = payload.translation || '';
            sourceEl.hidden = !payload.source;
            translationEl.hidden = !payload.translation;
          }
        } catch (error) { /* ignore */ }
      });
    }

    async function ensureAudio() {
      if (ctx) return;
      ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      var stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      var input = ctx.createMediaStreamSource(stream);
      processor = ctx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = function (event) {
        if (!recording || !ws || ws.readyState !== 1) return;
        var inputData = event.inputBuffer.getChannelData(0);
        var buffer = new ArrayBuffer(inputData.length * 2);
        var view = new DataView(buffer);
        for (var i = 0; i < inputData.length; i += 1) {
          var sample = Math.max(-1, Math.min(1, inputData[i]));
          view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        }
        ws.send(buffer);
      };
      processor.connect(ctx.destination);
    }

    talk.addEventListener('pointerdown', async function (event) {
      event.preventDefault();
      try {
        await ensureAudio();
        if (ctx && ctx.state === 'suspended') await ctx.resume();
        recording = true;
        talk.classList.add('recording');
        talk.textContent = '正在聆听…';
      } catch (error) {
        setStatus('无法访问麦克风：' + error.message);
      }
    });

    function stop() {
      recording = false;
      talk.classList.remove('recording');
      talk.textContent = '按住说话';
    }

    talk.addEventListener('pointerup', stop);
    talk.addEventListener('pointercancel', stop);
    talk.addEventListener('pointerleave', stop);

    connect();
  </script>
</body>
</html>
`;

class LanService extends EventEmitter {
  constructor({ logger = console } = {}) {
    super();
    this.logger = logger;
    this.server = null;
    this.wss = null;
    this.port = 0;
    this.clients = new Set();
    this.running = false;
  }

  _lanIp() {
    const interfaces = os.networkInterfaces();
    const candidates = [];
    for (const name of Object.keys(interfaces)) {
      for (const item of interfaces[name] || []) {
        if (item.family === 'IPv4' && !item.internal) candidates.push(item.address);
      }
    }
    return candidates[0] || '127.0.0.1';
  }

  url() {
    return `http://${this._lanIp()}:${this.port}`;
  }

  async qrDataUrl() {
    try {
      const { toDataURL } = require('qrcode');
      return await toDataURL(this.url(), { width: 260, margin: 1, color: { dark: '#06222d', light: '#e8fbff' } });
    } catch (error) {
      this.logger?.warn?.(`[青译 lan] qr failed: ${error?.message || error}`);
      return null;
    }
  }

  async start(preferredPort = 8899) {
    if (this.running) return this.status();
    const server = http.createServer((request, response) => {
      if (request.url === '/' || request.url === '/index.html') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        response.end(MOBILE_PAGE);
        return;
      }
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not Found');
    });
    const wss = new WebSocketServer({ server, path: '/ws' });
    wss.on('connection', (socket) => {
      this.clients.add(socket);
      socket.send(JSON.stringify({ type: 'hello', app: 'CyanTrans' }));
      socket.on('message', (data, isBinary) => {
        if (isBinary) {
          this.emit('audio', Buffer.isBuffer(data) ? data : Buffer.from(data));
          return;
        }
        try {
          const payload = JSON.parse(String(data));
          if (payload?.type === 'ping') socket.send(JSON.stringify({ type: 'pong' }));
        } catch {
          // Ignore malformed control frames.
        }
      });
      socket.on('close', () => this.clients.delete(socket));
      socket.on('error', () => this.clients.delete(socket));
      this.emit('clients', this.clients.size);
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(preferredPort, '0.0.0.0', resolve);
    }).catch(async () => {
      await new Promise((resolve) => {
        server.listen(0, '0.0.0.0', resolve);
      });
    });
    this.server = server;
    this.wss = wss;
    this.port = server.address().port;
    this.running = true;
    this.logger?.log?.(`[青译 lan] listening on ${this.url()}`);
    return this.status();
  }

  broadcast(payload) {
    if (!this.running || !this.clients.size) return false;
    const data = JSON.stringify(payload);
    for (const socket of this.clients) {
      try {
        if (socket.readyState === 1) socket.send(data);
      } catch {
        // A dropped phone must never break the loop.
      }
    }
    return true;
  }

  async status() {
    return {
      running: this.running,
      url: this.running ? this.url() : '',
      ip: this._lanIp(),
      port: this.port,
      clients: this.clients.size,
      qr: this.running ? await this.qrDataUrl() : null,
    };
  }

  async stop() {
    if (!this.running) return { running: false };
    for (const socket of this.clients) {
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    }
    this.clients.clear();
    try {
      this.wss?.close();
    } catch {
      // Best effort.
    }
    await new Promise((resolve) => {
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close(() => resolve());
    });
    this.server = null;
    this.wss = null;
    this.port = 0;
    this.running = false;
    return { running: false };
  }
}

module.exports = { LanService };
