'use strict';

const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'antigravity.db');
let db = null;

function initSchema(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS skill_scores (
      cf_handle TEXT NOT NULL,
      topic_tag TEXT NOT NULL,
      elo_rating REAL DEFAULT 1200,
      last_updated TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (cf_handle, topic_tag)
    );

    CREATE TABLE IF NOT EXISTS elo_updates (
      session_id TEXT PRIMARY KEY,
      cf_handle TEXT,
      verdict TEXT,
      editorial_used INTEGER DEFAULT 0,
      updates TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
}

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    initSchema(db);
  }
  return db;
}

function initElo(database) {
  db = database || getDb();
  initSchema(db);
  return db;
}

const ELO_WEIGHTS = Object.freeze({
  clean_ac: 1.0,
  editorial_ac: 0.55,
  fail: 0.0
});

function calculateEloWithScore(userElo, problemRating, actualScore, K = 32) {
  const expectedScore = 1 / (1 + Math.pow(10, (problemRating - userElo) / 400));
  return userElo + K * (actualScore - expectedScore);
}

function calculateElo(userElo, problemRating, isWin) {
  return calculateEloWithScore(userElo, problemRating, isWin ? 1 : 0, 32);
}

function updateTopicElo(cfHandle, tags, problemRating, verdict, options = {}) {
  if (!cfHandle || !Array.isArray(tags) || tags.length === 0) return [];
  const database = options.db || getDb();
  const sessionId = options.sessionId ? String(options.sessionId) : null;
  if (sessionId) {
    const prior = database.prepare('SELECT updates FROM elo_updates WHERE session_id = ?').get(sessionId);
    if (prior) {
      try {
        return JSON.parse(prior.updates || '[]');
      } catch {
        return [];
      }
    }
  }

  const editorialUsed = Boolean(options.editorialUsed ?? options.editorial_used);
  const normalizedVerdict = String(verdict || '').toUpperCase();
  const isAC = normalizedVerdict === 'OK' || normalizedVerdict === 'AC' || normalizedVerdict === 'ACCEPTED';
  const actualScore = isAC
    ? (editorialUsed ? ELO_WEIGHTS.editorial_ac : ELO_WEIGHTS.clean_ac)
    : ELO_WEIGHTS.fail;
  const rating = Number.isFinite(Number(problemRating)) && Number(problemRating) > 0 ? Number(problemRating) : 1200;
  const K = Number.isFinite(Number(options.K)) ? Number(options.K) : 32;
  const updates = [];

  for (const tag of [...new Set(tags.filter(Boolean).map(String))]) {
    const row = database.prepare('SELECT elo_rating FROM skill_scores WHERE cf_handle = ? AND topic_tag = ?').get(cfHandle, tag);
    const previousElo = row ? Number(row.elo_rating) : 1200;
    const rawNewElo = calculateEloWithScore(previousElo, rating, actualScore, K);
    const newElo = Math.max(0, Math.min(4000, rawNewElo));
    if (row) {
      database.prepare(`UPDATE skill_scores SET elo_rating = ?, last_updated = datetime('now') WHERE cf_handle = ? AND topic_tag = ?`)
        .run(newElo, cfHandle, tag);
    } else {
      database.prepare(`INSERT INTO skill_scores (cf_handle, topic_tag, elo_rating, last_updated) VALUES (?, ?, ?, datetime('now'))`)
        .run(cfHandle, tag, newElo);
    }
    updates.push({
      tag,
      previous_elo: Number(previousElo.toFixed(2)),
      new_elo: Number(newElo.toFixed(2)),
      delta: Number((newElo - previousElo).toFixed(2)),
      outcome: isAC ? (editorialUsed ? 'editorial_ac' : 'clean_ac') : 'fail',
      editorial_used: editorialUsed
    });
  }

  if (sessionId) {
    database.prepare(`
      INSERT OR REPLACE INTO elo_updates (session_id, cf_handle, verdict, editorial_used, updates)
      VALUES (?, ?, ?, ?, ?)
    `).run(sessionId, cfHandle, normalizedVerdict || 'UNKNOWN', editorialUsed ? 1 : 0, JSON.stringify(updates));
  }
  return updates;
}

function applyMasteryDecay() {
  const database = getDb();
  console.log('[Elo Engine] Running nightly mastery decay...');
  const result = database.prepare(`
    UPDATE skill_scores
    SET elo_rating = elo_rating * 0.99
    WHERE (julianday('now') - julianday(last_updated)) > 21
  `).run();
  console.log(`[Elo Engine] Decay applied to ${result.changes} inactive topics.`);
  return result.changes;
}

function close() {
  if (db) db.close();
  db = null;
}

module.exports = {
  initElo,
  updateTopicElo,
  applyMasteryDecay,
  calculateElo,
  calculateEloWithScore,
  ELO_WEIGHTS,
  close
};
