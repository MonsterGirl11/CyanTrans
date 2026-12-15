'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  HistoryStore,
  RETENTION_MS,
  dayStart,
} = require('../../src/main/history-store.cjs');

const TEST_TMP = path.join(__dirname, '..', '..', '.tmp-tests');
fs.mkdirSync(TEST_TMP, { recursive: true });
const dirs = [];

test.after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  try {
    fs.rmdirSync(TEST_TMP);
  } catch {
    // Another suite still owns it.
  }
});

function makeStore(nowRef) {
  const dir = fs.mkdtempSync(path.join(TEST_TMP, 'fuyi-history-'));
  dirs.push(dir);
  const store = new HistoryStore({
    filePath: path.join(dir, 'history.sqlite3'),
    now: () => nowRef.value,
  });
  return { store, dir };
}

function record(timestamp, overrides = {}) {
  return {
    timestamp,
    sourceText: 'Hello world',
    translationText: '你好，世界',
    sourceLanguage: 'en',
    targetLanguage: 'zh',
    audioSource: 'system',
    engine: 'openai',
    ...overrides,
  };
}

test('writes all required fields and returns newest first', () => {
  const nowRef = { value: new Date(2026, 0, 10, 12, 0, 0).getTime() };
  const { store } = makeStore(nowRef);
  store.add(record(nowRef.value - 1000, { sourceText: 'older', translationText: '旧' }));
  store.add(record(nowRef.value, { sourceText: 'newer', translationText: '新' }));

  const rows = store.list();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].source_text, 'newer');
  assert.equal(rows[0].translation_text, '新');
  assert.equal(rows[0].source_language, 'en');
  assert.equal(rows[0].target_language, 'zh');
  assert.equal(rows[0].audio_source, 'system');
  assert.equal(rows[0].engine, 'openai');
  assert.ok(rows[0].timestamp > rows[1].timestamp);
  store.close();
});

test('deletes records older than seven days at startup and on write', () => {
  const nowRef = { value: new Date(2026, 0, 10, 12, 0, 0).getTime() };
  const { store, dir } = makeStore(nowRef);
  const oldTimestamp = nowRef.value - RETENTION_MS - 1000;
  store.add(record(nowRef.value - 1000, { sourceText: 'keep' }));
  store.add(record(oldTimestamp, { sourceText: 'expire-on-next-write' }));
  // add() cleans up before insert, so the deliberately old record is not
  // removed until the next cleanup/list pass.
  store.cleanup();
  assert.equal(store.list().some((row) => row.source_text === 'expire-on-next-write'), false);
  assert.equal(store.list().some((row) => row.source_text === 'keep'), true);
  store.close();

  // Re-open after another 8 days: constructor cleanup must remove the old row.
  nowRef.value += RETENTION_MS + 1000;
  const reopened = new HistoryStore({
    filePath: path.join(dir, 'history.sqlite3'),
    now: () => nowRef.value,
  });
  assert.equal(reopened.list().length, 0);
  reopened.close();
});

test('filters by local date range and searches both texts', () => {
  const nowRef = { value: new Date(2026, 0, 10, 12, 0, 0).getTime() };
  const { store } = makeStore(nowRef);
  store.add(record(new Date(2026, 0, 8, 9, 0, 0).getTime(), {
    sourceText: 'Monday meeting',
    translationText: '周一会议',
  }));
  store.add(record(new Date(2026, 0, 9, 9, 0, 0).getTime(), {
    sourceText: 'Tuesday note',
    translationText: '周二记录',
  }));
  store.add(record(new Date(2026, 0, 10, 9, 0, 0).getTime(), {
    sourceText: 'Tuesday percent 100%',
    translationText: '百分之十',
  }));

  assert.equal(store.list({ from: '2026-01-09', to: '2026-01-09' }).length, 1);
  assert.equal(store.list({ query: 'Monday' }).length, 1);
  assert.equal(store.list({ query: '周二' }).length, 1);
  assert.equal(store.list({ query: 'percent' }).length, 1);
  assert.equal(store.list({ query: '%' }).length, 1);
  assert.equal(store.list({ query: '_' }).length, 0);
  assert.equal(dayStart('2026-01-09'), new Date(2026, 0, 9).getTime());
  assert.equal(dayStart('2026-02-30'), null);
  store.close();
});

test('rejects empty records without writing', () => {
  const nowRef = { value: Date.now() };
  const { store } = makeStore(nowRef);
  assert.equal(store.add({ timestamp: nowRef.value }), null);
  assert.equal(store.list().length, 0);
  store.close();
});

test('manual translation updates only the requested record', () => {
  const nowRef = { value: new Date(2026, 0, 10, 12, 0, 0).getTime() };
  const { store } = makeStore(nowRef);
  const first = store.add(record(nowRef.value, {
    sourceText: 'First source',
    translationText: '',
  }));
  const second = store.add(record(nowRef.value + 1000, {
    sourceText: 'Second source',
    translationText: '',
  }));

  assert.equal(store.get(first).translation_text, '');
  const updated = store.setTranslation(first, '手动补译');
  assert.equal(updated.translation_text, '手动补译');
  assert.equal(store.get(second).translation_text, '');
  assert.equal(store.get(999999), null);
  store.close();
});
