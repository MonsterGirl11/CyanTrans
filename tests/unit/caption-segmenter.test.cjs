'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CaptionSegmenter, findBoundary } = require('../../src/main/caption-segmenter.cjs');

test('appends source and translation deltas to one current caption', () => {
  const segmenter = new CaptionSegmenter();
  segmenter.addSourceDelta('Hello ', 1000);
  segmenter.addTranslationDelta('你好，', 1001);
  const snapshot = segmenter.snapshot();

  assert.equal(snapshot.current.source, 'Hello ');
  assert.equal(snapshot.current.translation, '你好，');
  assert.equal(snapshot.previous, null);
});

test('finalizes the current caption after the configured silence window', () => {
  const start = Date.now();
  const segmenter = new CaptionSegmenter({ finalizeAfterMs: 800 });
  segmenter.addSourceDelta('Hello world', start);
  segmenter.addTranslationDelta('你好，世界', start);
  segmenter.setSpeaking(false, start + 100);

  assert.equal(segmenter.tick(start + 500), null);
  const finalized = segmenter.tick(start + 1000);
  assert.ok(finalized);
  assert.equal(finalized.current.translation, '');
  assert.equal(finalized.previous.translation, '你好，世界');
  assert.equal(finalized.previous.source, 'Hello world');
});

test('does not finalize while the speaker is still active', () => {
  const segmenter = new CaptionSegmenter({ finalizeAfterMs: 400 });
  segmenter.setSpeaking(true, 1000);
  segmenter.addTranslationDelta('还在说话', 5000);
  assert.equal(segmenter.tick(9000), null);
  assert.equal(segmenter.snapshot().current.translation, '还在说话');
});

test('splits an unbounded continuous translation at a safe boundary', () => {
  const segmenter = new CaptionSegmenter({ maxChars: 80 });
  segmenter.setSpeaking(true, 0);
  const longText =
    'This is a long continuous sentence, and it keeps going without a pause. ' +
    'It must not make the overlay grow forever, so it should roll over into the previous line.';
  for (let index = 0; index < longText.length; index += 7) {
    segmenter.addTranslationDelta(longText.slice(index, index + 7), index * 10);
  }
  const snapshot = segmenter.snapshot();
  assert.ok(snapshot.previous);
  assert.ok(snapshot.current.translation.length <= 80);
  assert.ok(snapshot.previous.translation.length <= 80);
  assert.ok(snapshot.revision > 0);
  assert.match(snapshot.current.translation, /line\.?$/u);
});

test('reset drops old captions', () => {
  const segmenter = new CaptionSegmenter();
  segmenter.addTranslationDelta('old caption');
  segmenter.finalize(2000);
  segmenter.reset(3000);
  const snapshot = segmenter.snapshot();
  assert.equal(snapshot.current.translation, '');
  assert.equal(snapshot.previous, null);
  assert.deepEqual(snapshot.history, []);
});

test('keeps a bounded rolling caption history for the 3-5 line subtitle stack', () => {
  const segmenter = new CaptionSegmenter({ historyLimit: 4 });
  for (let index = 0; index < 7; index += 1) {
    segmenter.addSourceDelta(`source-${index}`);
    segmenter.addTranslationDelta(`译文-${index}`);
    segmenter.finalize(2000 + index * 1000);
  }
  const snapshot = segmenter.snapshot();
  assert.equal(snapshot.history.length, 4);
  assert.deepEqual(
    snapshot.history.map((entry) => entry.translation),
    ['译文-3', '译文-4', '译文-5', '译文-6'],
  );
  assert.equal(snapshot.previous.translation, '译文-6');
});

test('findBoundary prefers punctuation near the budget', () => {
  const text = 'First sentence. Second sentence should be split here and then continue.';
  const boundary = findBoundary(text, 32);
  assert.ok(boundary > 10);
  assert.ok(boundary <= 32);
});
