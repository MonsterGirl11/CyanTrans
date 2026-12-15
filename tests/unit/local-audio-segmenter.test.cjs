'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PcmSpeechSegmenter,
  frameRms,
} = require('../../src/main/local/audio-segmenter.cjs');
const { pcmSilence, pcmTone } = require('../helpers/mock-local-worker.cjs');

const BYTES_PER_MS = (24000 * 2) / 1000; // 48 bytes per millisecond

function durationMs(buffer) {
  return buffer.length / BYTES_PER_MS;
}

function makeSegmenter(overrides = {}) {
  return new PcmSpeechSegmenter({
    frameMs: 20,
    preRollMs: 100,
    attackMs: 60,
    silenceMs: 400,
    minSegmentMs: 100,
    ...overrides,
  });
}

test('frame RMS distinguishes silence from speech', () => {
  assert.equal(frameRms(pcmSilence(20)), 0);
  const tone = frameRms(pcmTone(20, { amplitude: 12000 }));
  assert.ok(tone > 0.15 && tone < 0.4, `unexpected tone rms ${tone}`);
});

test('pure silence produces no segments and no buffered audio', () => {
  const segmenter = makeSegmenter();
  const segments = segmenter.push(pcmSilence(1500));
  assert.deepEqual(segments, []);
  assert.equal(segmenter.emittedSegments, 0);
  assert.equal(segmenter.bufferedMs, 0);
  assert.equal(segmenter.isSpeaking, false);
});

test('speech is emitted once after the silence window', () => {
  const segmenter = makeSegmenter();
  const segments = [];
  segments.push(...segmenter.push(pcmSilence(120)));
  segments.push(...segmenter.push(pcmTone(200, { amplitude: 12000 })));
  segments.push(...segmenter.push(pcmSilence(300)));
  assert.equal(segments.length, 0, 'must not close before 400 ms of silence');
  segments.push(...segmenter.push(pcmSilence(120)));

  assert.equal(segments.length, 1);
  const duration = durationMs(segments[0]);
  assert.ok(duration >= 600 && duration <= 750, `unexpected segment ${duration} ms`);
  let peak = 0;
  for (let index = 0; index < segments[0].length; index += 2) {
    peak = Math.max(peak, Math.abs(segments[0].readInt16LE(index)));
  }
  assert.ok(peak > 3000, 'segment should contain the tone samples');
  assert.equal(segmenter.emittedSegments, 1);
  assert.equal(segmenter.isSpeaking, false);
});

test('two utterances separated by silence produce two segments', () => {
  const segmenter = makeSegmenter();
  const segments = [];
  segments.push(...segmenter.push(pcmTone(150, { amplitude: 12000 })));
  segments.push(...segmenter.push(pcmSilence(480)));
  segments.push(...segmenter.push(pcmTone(150, { amplitude: 12000 })));
  segments.push(...segmenter.push(pcmSilence(480)));
  assert.equal(segments.length, 2);
  for (const segment of segments) {
    assert.ok(durationMs(segment) > 400);
  }
});

test('flush closes a trailing utterance without waiting for silence', () => {
  const segmenter = makeSegmenter();
  const segments = segmenter.push(pcmTone(220, { amplitude: 12000 }));
  assert.equal(segments.length, 0);
  const trailing = segmenter.flush();
  assert.equal(trailing.length, 1);
  assert.ok(durationMs(trailing[0]) >= 180);
  assert.equal(segmenter.flush().length, 0);
});

test('short blips below the minimum duration are dropped', () => {
  const segmenter = makeSegmenter({ minSegmentMs: 600 });
  const segments = [];
  segments.push(...segmenter.push(pcmTone(80, { amplitude: 12000 })));
  segments.push(...segmenter.push(pcmSilence(480)));
  assert.deepEqual(segments, []);
});

test('a long monologue is flushed at the maximum segment length', () => {
  const segmenter = makeSegmenter({ maxSegmentMs: 500, silenceMs: 400 });
  const segments = segmenter.push(pcmTone(1400, { amplitude: 12000 }));
  assert.ok(segments.length >= 2, `expected continuation chunks, got ${segments.length}`);
  const flushed = segmenter.flush();
  const all = [...segments, ...flushed];
  const total = all.reduce((sum, segment) => sum + durationMs(segment), 0);
  assert.ok(total >= 1200 && total <= 1450, `unexpected total ${total} ms`);
  assert.equal(segmenter.isSpeaking, false);
});

test('reset clears buffered state; setSilenceMs clamps', () => {
  const segmenter = makeSegmenter();
  segmenter.push(pcmTone(300, { amplitude: 12000 }));
  assert.equal(segmenter.isSpeaking, true);
  segmenter.reset();
  assert.equal(segmenter.isSpeaking, false);
  assert.equal(segmenter.bufferedMs, 0);
  segmenter.setSilenceMs(10);
  assert.equal(segmenter.silenceMs, 300);
  segmenter.setSilenceMs(99999);
  assert.equal(segmenter.silenceMs, 4000);
});
