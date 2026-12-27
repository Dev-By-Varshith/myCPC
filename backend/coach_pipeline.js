'use strict';

const Database = require('better-sqlite3');
const path = require('path');
const {
  getLLMConfig,
  runTwoStageSocratic,
  sanitizeForLLM
} = require('./llm');

const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'antigravity.db');
let db = null;

function initCoach(database) {
  db = database || getDb();
  db.prepare(`
    CREATE TABLE IF NOT EXISTS coach_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL UNIQUE,
      headline TEXT,
      highlight TEXT,
      diagnosed_mistakes TEXT,
      topic_trend TEXT,
      socratic_question TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `).run();
  return db;
}

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    initCoach(db);
  }
  return db;
}

async function fetchProblemTags(problemId) {
  try {
    const match = String(problemId || '').match(/^(\d+)([A-Z]\d?)$/i);
    if (!match) return [];
    const [, contestId, index] = match;
    const res = await fetch(`https://codeforces.com/api/contest.standings?contestId=${contestId}&from=1&count=1`);
    const data = await res.json();
    if (data.status === 'OK' && data.result && data.result.problems) {
      const problem = data.result.problems.find(p => p.index === index.toUpperCase());
      if (problem) return problem.tags || [];
    }
  } catch (e) {
    console.error('[Coach] Failed to fetch CF problem tags:', e.message);
  }
  return [];
}

function generateRuleBasedReport(features) {
  const timeMins = Math.floor((features.time_taken_sec || 0) / 60);
  const timeSec = (features.time_taken_sec || 0) % 60;
  let headline = '';
  let highlight = '';
  const mistakes = [];
  const verdict = String(features.verdict || '');

  if (verdict === 'OK' || verdict === 'AC' || verdict === 'ACCEPTED') {
    if ((features.edit_churn_score || 0) > 5) {
      headline = 'Solved but with excessive rewrites';
      highlight = `You got the right answer in ${timeMins}m ${timeSec}s.`;
      mistakes.push({
        timestamp: `${Math.floor(timeMins / 2)}:00`,
        issue: 'High Edit Churn',
        explanation: `Your edit churn score of ${features.edit_churn_score} suggests heavy trial-and-error. Planning your approach before coding would reduce wasted keystrokes.`
      });
    } else {
      headline = 'Clean solve with good execution';
      highlight = `Solved in ${timeMins}m ${timeSec}s with controlled editing.`;
    }
  } else if (verdict === 'TLE' || verdict === 'TIME_LIMIT_EXCEEDED') {
    headline = 'Time limit exceeded — wrong complexity';
    highlight = (features.idle_gaps_count || 0) < 2 ? 'You started coding quickly without much hesitation.' : 'You took time to think before coding.';
    mistakes.push({
      timestamp: `${Math.min(timeMins, 5)}:00`,
      issue: 'Wrong Complexity',
      explanation: 'Your solution exceeded the time limit. Review the problem constraints and consider whether a more efficient algorithm would fit.'
    });
  } else if (verdict === 'WA' || verdict === 'WRONG_ANSWER') {
    headline = 'Wrong answer — logic or edge case error';
    highlight = (features.edit_churn_score || 0) < 3 ? 'Your code was concise, suggesting a clear mental model.' : 'You explored multiple approaches before submitting.';
    mistakes.push({
      timestamp: `${Math.min(timeMins, 3)}:00`,
      issue: 'Incorrect Logic',
      explanation: 'Your solution produced wrong output. Check boundary conditions, off-by-one errors, and whether your approach handles all edge cases.'
    });
  } else {
    headline = `${verdict || 'UNKNOWN'} — runtime or compilation issue`;
    highlight = 'Debugging runtime errors builds resilience.';
    mistakes.push({
      timestamp: '01:00',
      issue: verdict || 'Runtime Error',
      explanation: 'Common causes: array out of bounds, integer overflow, or stack overflow from deep recursion.'
    });
  }

  if (features.burst_submit_flag) {
    mistakes.push({
      timestamp: `${timeMins}:00`,
      issue: 'Burst Submitting',
      explanation: 'You submitted multiple times within 2 minutes. Slow down and trace through a test case before resubmitting.'
    });
  }
  if (features.stuck_switch_flag) {
    mistakes.push({
      timestamp: `${Math.floor(timeMins * 0.6)}:00`,
      issue: 'Stuck then Context Switch',
      explanation: 'You were idle then switched files. When stuck, write the approach out or simplify to a smaller test case.'
    });
  }

  let socratic = '';
  if (verdict === 'TLE' || verdict === 'TIME_LIMIT_EXCEEDED') {
    socratic = 'What is the maximum input size, and what is the highest time complexity that can handle it within 2 seconds?';
  } else if (verdict === 'WA' || verdict === 'WRONG_ANSWER') {
    socratic = 'Can you find the smallest input where your solution gives the wrong output?';
  } else if (verdict === 'OK' || verdict === 'AC' || verdict === 'ACCEPTED') {
    socratic = 'Could you solve this same problem with a different data structure to improve your understanding?';
  } else {
    socratic = 'Before running your code, did you trace through it manually with the sample test cases?';
  }

  return {
    headline,
    highlight,
    diagnosed_mistakes: mistakes,
    topic_trend: { tag: features.problem_id, status: (verdict === 'OK' || verdict === 'AC' || verdict === 'ACCEPTED') ? 'Improving' : 'Needs review' },
    socratic_question: socratic
  };
}

function buildFeatureFingerprint(features, ruleReport) {
  const isAC = ['OK', 'AC', 'ACCEPTED'].includes(String(features.verdict || '').toUpperCase());
  const churn = Number(features.edit_churn_score || 0);
  const idle = Number(features.idle_gaps_count || 0);
  return {
    archetype: isAC ? (churn > 5 ? 'Thrasher' : 'Balanced Builder') : (features.burst_submit_flag ? 'Tilter' : 'Refiner'),
    bottleneck_diagnosis: ruleReport.diagnosed_mistakes?.[0]?.issue || 'No blocking bottleneck detected.',
    planning_ratio: flipToRatio(idle),
    thrash_index: Math.min(1, churn / 10),
    red_score: features.stuck_switch_flag ? 0.5 : 0.2,
    tilt_score: features.burst_submit_flag ? 0.6 : 0.15,
    deterministic: true
  };
}

function flipToRatio(idle) {
  if (idle <= 0) return 0;
  return Math.min(1, 0.1 * idle);
}

async function generateCoachReport(sessionId, options = {}) {
  const database = options.db || getDb();
  const existing = database.prepare(`SELECT * FROM coach_reports WHERE session_id = ?`).get(sessionId);
  if (existing) return existing;

  const session = database.prepare(`SELECT * FROM sessions WHERE id = ?`).get(sessionId);
  let features;
  if (session) {
    features = database.prepare(`SELECT * FROM submissions_features WHERE session_started_at = ?`).get(session.started_at);
  }
  if (!features) {
    features = database.prepare(`SELECT * FROM submissions_features WHERE id = ?`).get(sessionId);
  }
  if (!features) {
    const cs = database.prepare(`SELECT * FROM coach_sessions WHERE id = ?`).get(sessionId);
    if (cs && cs.problem_id && cs.final_verdict && typeof cs.time_taken_sec === 'number') {
      features = {
        cf_handle: cs.cf_handle || 'unknown',
        session_started_at: cs.started_at || 0,
        problem_id: cs.problem_id,
        time_taken_sec: cs.time_taken_sec,
        idle_gaps_count: 0,
        max_idle_gap_sec: 0,
        edit_churn_score: 0,
        burst_submit_flag: cs.hints_used > 1 ? 1 : 0,
        stuck_switch_flag: cs.editorial_used ? 1 : 0,
        verdict: cs.final_verdict
      };
    }
  }
  if (!features) {
    throw new Error('No tracked session telemetry found for this session. Complete a measured session first.');
  }

  const tags = await fetchProblemTags(features.problem_id);
  const tagString = tags.length > 0 ? tags.join(', ') : 'unknown';
  const ruleReport = generateRuleBasedReport(features);
  let llmResponse = ruleReport;

  const config = options.config || getLLMConfig(options.userGeminiKey);
  if (config) {
    try {
      const fingerprint = buildFeatureFingerprint(features, ruleReport);
      const metrics = sanitizeForLLM({
        problem_id: features.problem_id,
        problem_tags: tags,
        verdict: features.verdict,
        time_taken_sec: features.time_taken_sec,
        idle_gaps_count: features.idle_gaps_count,
        max_idle_gap_sec: features.max_idle_gap_sec,
        edit_churn_score: features.edit_churn_score,
        burst_submit_flag: Boolean(features.burst_submit_flag),
        stuck_switch_flag: Boolean(features.stuck_switch_flag)
      }, features.cf_handle);
      const outcome = await runTwoStageSocratic({
        fingerprint: sanitizeForLLM(fingerprint, features.cf_handle),
        metrics,
        handle: features.cf_handle,
        config
      });
      if (outcome && !outcome.failed && outcome.report) {
        const r = outcome.report;
        const isAC = ['OK', 'AC', 'ACCEPTED'].includes(String(features.verdict || '').toUpperCase());
        llmResponse = {
          headline: String(r.styleSummary || ruleReport.headline).split(/\.\s+/)[0].slice(0, 100) || ruleReport.headline,
          highlight: r.merit || ruleReport.highlight,
          diagnosed_mistakes: Array.isArray(r.strugglePoints) && r.strugglePoints.length ? r.strugglePoints : ruleReport.diagnosed_mistakes,
          topic_trend: { tag: tagString, status: isAC ? 'Improving' : 'Needs review' },
          socratic_question: r.socratic_question || ruleReport.socratic_question
        };
      }
    } catch (e) {
      console.error('[Coach] Two-stage LLM failed, using deterministic coach report:', e.message);
    }
  }

  initCoach(database);
  database.prepare(`
    INSERT INTO coach_reports
    (session_id, headline, highlight, diagnosed_mistakes, topic_trend, socratic_question)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    sessionId,
    llmResponse.headline,
    llmResponse.highlight,
    JSON.stringify(llmResponse.diagnosed_mistakes),
    JSON.stringify(llmResponse.topic_trend),
    llmResponse.socratic_question
  );

  return database.prepare(`SELECT * FROM coach_reports WHERE session_id = ?`).get(sessionId);
}

module.exports = { initCoach, generateCoachReport };
