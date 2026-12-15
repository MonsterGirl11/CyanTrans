'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { WebSocketServer } = require('ws');
const {
  buildTranslationUrl,
  humanizeTransportError,
  OpenAIRealtimeTranslator,
} = require('../../src/main/providers/openai-realtime-translator.cjs');

test('builds the documented Realtime translation WebSocket URL', () => {
  const url = buildTranslationUrl(
    'https://api.openai.com/v1',
    'gpt-realtime-translate',
  );
  assert.equal(url.protocol, 'wss:');
  assert.equal(url.pathname, '/v1/realtime/translations');
  assert.equal(url.searchParams.get('model'), 'gpt-realtime-translate');
});

test('allows ws:// only for localhost test servers', () => {
  const local = buildTranslationUrl('http://127.0.0.1:1234/v1', 'test-model');
  assert.equal(local.protocol, 'ws:');
  assert.throws(
    () => buildTranslationUrl('http://example.com/v1', 'test-model'),
    /localhost/iu,
  );
});

test('maps HTTP 401 to a useful Chinese error', () => {
  const error = humanizeTransportError(new Error('Unexpected server response: 401'));
  assert.equal(error.code, 'unauthorized');
  assert.match(error.message, /鉴权失败/u);
});

test('speaks the Realtime translation protocol and produces bilingual deltas', { timeout: 12000 }, async () => {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(wss, 'listening');
  const { port } = wss.address();

  const received = [];
  let audioResolve;
  const audioReceived = new Promise((resolve) => {
    audioResolve = resolve;
  });
  let authHeader = null;
  let requestUrl = null;

  wss.on('connection', (socket, request) => {
    authHeader = request.headers.authorization;
    requestUrl = request.url;
    socket.send(JSON.stringify({ type: 'session.created', session: { id: 'sess_test' } }));

    socket.on('message', (raw) => {
      const event = JSON.parse(raw.toString());
      received.push(event);

      if (event.type === 'session.update') {
        assert.equal(event.session.audio.output.language, 'ja');
        assert.equal(event.session.audio.input.transcription.model, 'gpt-4o-transcribe');
        socket.send(
          JSON.stringify({
            type: 'session.updated',
            session: { id: 'sess_test', type: 'translation', model: 'test', audio: {} },
          }),
        );
      }

      if (event.type === 'session.input_audio_buffer.append') {
        audioResolve(event);
      }

      if (event.type === 'session.close') {
        socket.send(JSON.stringify({ type: 'session.closed' }));
        socket.close(1000);
      }
    });
  });

  const translator = new OpenAIRealtimeTranslator({
    apiKey: 'sk-test-key',
    baseUrl: `http://127.0.0.1:${port}/v1`,
    targetLanguage: 'ja',
    includeSource: true,
    transcriptionModel: 'gpt-4o-transcribe',
    logger: { warn() {}, error() {} },
  });

  const sourceDeltas = [];
  const translationDeltas = [];
  translator.on('sourceDelta', (delta) => sourceDeltas.push(delta));
  translator.on('translationDelta', (delta) => translationDeltas.push(delta));

  try {
    await translator.start();
    assert.equal(authHeader, 'Bearer sk-test-key');
    assert.match(requestUrl, /\/v1\/realtime\/translations\?model=gpt-realtime-translate$/u);
    assert.equal(
      received.filter((event) => event.type === 'session.update').length,
      1,
    );

    translator.pushAudio(Buffer.alloc(9600, 1));
    const audioEvent = await Promise.race([
      audioReceived,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('audio append not received')), 3000),
      ),
    ]);
    assert.equal(audioEvent.type, 'session.input_audio_buffer.append');
    assert.equal(Buffer.from(audioEvent.audio, 'base64').length, 9600);

    const [socket] = wss.clients;
    socket.send(JSON.stringify({ type: 'session.input_transcript.delta', delta: 'こんにちは' }));
    socket.send(JSON.stringify({ type: 'session.output_transcript.delta', delta: '你好' }));
    await new Promise((resolve) => setTimeout(resolve, 120));

    assert.deepEqual(sourceDeltas, ['こんにちは']);
    assert.deepEqual(translationDeltas, ['你好']);
  } finally {
    await translator.stop().catch(() => {});
    for (const client of wss.clients) client.terminate();
    await new Promise((resolve) => wss.close(resolve));
  }
});
