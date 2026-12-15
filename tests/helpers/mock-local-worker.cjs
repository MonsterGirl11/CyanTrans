'use strict';

/**
 * In-process stand-in for the Python worker process.
 *
 * The DSH sandbox forbids `child_process.spawn` with piped stdio, so unit tests
 * cannot start a real Python interpreter. This helper provides the exact
 * JSON-lines protocol over PassThrough streams and is injected through
 * `LocalWorkerClient({ spawnImpl })`, exercising the same framing, request
 * matching, progress and shutdown paths.
 */
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');

const DEFAULT_READY = Object.freeze({
  type: 'ready',
  protocol: 1,
  python: 'mock-3.12',
  pid: 4242,
  whisperInstalled: true,
  supportedLanguages: [],
  whisperModels: ['tiny', 'base', 'small'],
  defaultModel: 'tiny',
  chunkType: 'MINISBD',
});

function createMockChild({ handler, readyInfo = DEFAULT_READY, ready = true, readyDelay = 0 } = {}) {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.pid = 4242;
  child.requests = [];

  let exited = false;
  const exit = (code = 0, signal = null) => {
    if (exited) return;
    exited = true;
    child.emit('exit', code, signal);
  };
  child.kill = () => {
    exit(null, 'SIGTERM');
    return true;
  };

  const send = (payload) => {
    if (!child.stdout.writable) return;
    child.stdout.write(`${JSON.stringify(payload)}\n`);
  };

  const api = {
    child,
    send,
    reply(result, id) {
      send({ type: 'result', id: id === undefined ? null : id, ok: true, result });
    },
    fail(error, id) {
      send({
        type: 'result',
        id: id === undefined ? null : id,
        ok: false,
        error: {
          retryable: true,
          ...(error && typeof error === 'object'
            ? error
            : { code: 'mock_error', message: String(error) }),
        },
      });
    },
    progress(payload, id) {
      send({ type: 'progress', id: id === undefined ? null : id, ...payload });
    },
    exit,
  };

  const defaultHandler = (message, replyApi) => {
    if (message.command === 'echo') {
      replyApi.reply({ command: message.command, params: message.params }, message.id);
      return;
    }
    if (message.command === 'slow') return;
    replyApi.fail({ code: 'mock_unknown', message: `unknown ${message.command}` }, message.id);
  };

  let buffer = '';
  child.stdin.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) {
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          message = null;
        }
        if (message) {
          child.requests.push(message);
          if (message.command === 'shutdown') {
            api.reply({ bye: true }, message.id);
            setImmediate(() => exit(0));
          } else {
            try {
              const result = (handler || defaultHandler)(message, api);
              if (result && typeof result.catch === 'function') {
                result.catch((error) =>
                  api.fail(
                    { code: 'mock_handler_error', message: error?.message || String(error) },
                    message.id,
                  ),
                );
              }
            } catch (error) {
              api.fail(
                { code: 'mock_handler_error', message: error?.message || String(error) },
                message.id,
              );
            }
          }
        }
      }
      index = buffer.indexOf('\n');
    }
  });

  if (ready) {
    const timer = setTimeout(() => send(readyInfo), readyDelay);
    timer.unref?.();
  }

  return child;
}

function pcmTone(durationMs, { amplitude = 9000, sampleRate = 24000, frequency = 440 } = {}) {
  const frames = Math.max(0, Math.round((sampleRate * durationMs) / 1000));
  const buffer = Buffer.alloc(frames * 2);
  for (let index = 0; index < frames; index += 1) {
    const value = Math.round(
      amplitude * Math.sin((2 * Math.PI * frequency * index) / sampleRate),
    );
    buffer.writeInt16LE(value, index * 2);
  }
  return buffer;
}

function pcmSilence(durationMs, { sampleRate = 24000 } = {}) {
  return Buffer.alloc(Math.max(0, Math.round((sampleRate * durationMs) / 1000)) * 2);
}

module.exports = { DEFAULT_READY, createMockChild, pcmSilence, pcmTone };
