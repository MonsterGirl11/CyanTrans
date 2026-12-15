'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TEXT_CHARS = 20000;
const DEFAULT_LIMIT = 500;
const MAX_LIMIT = 1000;

function cleanText(value, limit = MAX_TEXT_CHARS) {
  if (typeof value !== 'string') return '';
  return value.replace(/\u0000/gu, '').slice(0, limit);
}

function cleanMeta(value, fallback = '') {
  return cleanText(value, 80).trim() || fallback;
}

function dayStart(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date.getTime();
}

function escapeLike(value) {
  return value.replace(/[\\%_]/gu, (match) => `\\${match}`);
}

/**
 * SQLite-backed translation history. The database lives in Electron's userData
 * directory; tests pass a workspace-local file path. Every open and every new
 * record enforces the 7-day retention window.
 */
class HistoryStore {
  constructor({
    filePath,
    retentionMs = RETENTION_MS,
    now = () => Date.now(),
  } = {}) {
    if (!filePath) throw new Error('HistoryStore requires a database file path.');
    this.filePath = path.resolve(filePath);
    this.retentionMs = Math.max(1000, Number(retentionMs) || RETENTION_MS);
    this.now = now;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.db = new DatabaseSync(this.filePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 3000;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS translation_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp INTEGER NOT NULL,
        source_text TEXT NOT NULL,
        translation_text TEXT NOT NULL,
        source_language TEXT NOT NULL,
        target_language TEXT NOT NULL,
        audio_source TEXT NOT NULL,
        engine TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_translation_history_timestamp
        ON translation_history(timestamp DESC);
    `);
    this.cleanup();
  }

  cleanup() {
    const cutoff = this.now() - this.retentionMs;
    const result = this.db
      .prepare('DELETE FROM translation_history WHERE timestamp < ?')
      .run(cutoff);
    return Number(result.changes) || 0;
  }

  add(record = {}) {
    const timestamp = Number(record.timestamp) || this.now();
    const sourceText = cleanText(record.sourceText);
    const translationText = cleanText(record.translationText);
    if (!sourceText && !translationText) return null;

    // Retention is enforced together with every write, not only at startup.
    this.cleanup();
    const result = this.db
      .prepare(
        `INSERT INTO translation_history
          (timestamp, source_text, translation_text, source_language,
           target_language, audio_source, engine)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        Math.round(timestamp),
        sourceText,
        translationText,
        cleanMeta(record.sourceLanguage, 'auto'),
        cleanMeta(record.targetLanguage, 'zh'),
        cleanMeta(record.audioSource, 'unknown'),
        cleanMeta(record.engine, 'unknown'),
      );
    return Number(result.lastInsertRowid) || null;
  }

  list({ from = '', to = '', query = '', limit = DEFAULT_LIMIT, offset = 0 } = {}) {
    this.cleanup();
    const clauses = [];
    const params = [];
    const start = dayStart(from);
    if (start !== null) {
      clauses.push('timestamp >= ?');
      params.push(start);
    }
    const endStart = dayStart(to);
    if (endStart !== null) {
      // "to" is inclusive for the whole local calendar day.
      clauses.push('timestamp < ?');
      params.push(endStart + 24 * 60 * 60 * 1000);
    }
    const needle = typeof query === 'string' ? query.trim().slice(0, 200) : '';
    if (needle) {
      const pattern = `%${escapeLike(needle)}%`;
      clauses.push("(source_text LIKE ? ESCAPE '\\' OR translation_text LIKE ? ESCAPE '\\')");
      params.push(pattern, pattern);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const pageSize = Math.min(
      MAX_LIMIT,
      Math.max(1, Number(limit) || DEFAULT_LIMIT),
    );
    const pageOffset = Math.max(0, Number(offset) || 0);
    const rows = this.db
      .prepare(
        `SELECT id, timestamp, source_text, translation_text, source_language,
                target_language, audio_source, engine
           FROM translation_history
           ${where}
          ORDER BY timestamp DESC, id DESC
          LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, pageOffset);
    return rows.map((row) => ({ ...row }));
  }

  get(id) {
    const row = this.db
      .prepare(
        `SELECT id, timestamp, source_text, translation_text, source_language,
                target_language, audio_source, engine
           FROM translation_history WHERE id = ?`,
      )
      .get(Number(id));
    return row ? { ...row } : null;
  }

  setTranslation(id, translationText) {
    const text = cleanText(translationText);
    if (!text) return this.get(id);
    this.db
      .prepare(
        'UPDATE translation_history SET translation_text = ? WHERE id = ?',
      )
      .run(text, Number(id));
    return this.get(id);
  }
  close() {
    try {
      this.db.close();
    } catch {
      // Already closed.
    }
  }
}

module.exports = {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  MAX_TEXT_CHARS,
  RETENTION_MS,
  HistoryStore,
  dayStart,
  escapeLike,
};

