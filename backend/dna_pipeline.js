'use strict';

const {
  initHarness,
  deriveBundleFromSession,
  computeCognitiveFingerprint,
  findMatchedPassiveEvents,
  upsertPassiveEvents,
  resolveProblemMeta,
  scheduleUpsolveAfterFail,
  normalizeVerdict
} = require('./harness');
const {
  getLLMConfig,
  runTwoStageSocratic,
  buildDeterministicPlanner
} = require('./llm');
const elo = require('./elo_engine');

let db;

function ensureColumn(targetDb, table, column, definition) {
  const cols = targetDb.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    targetDb.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function initDNA(_db) {
  db = _db;

  db.exec(`
    CREATE TABLE IF NOT EXISTS api_key_pool (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_value TEXT UNIQUE NOT NULL,
      label TEXT,
      requests_today INTEGER DEFAULT 0,
      tokens_today INTEGER DEFAULT 0,
      last_reset_date TEXT DEFAULT (date('now')),
      is_active INTEGER DEFAULT 1,
      added_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS dna_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cf_handle TEXT NOT NULL,
      problem_name TEXT NOT NULL,
      problem_config TEXT,
      session_events TEXT NOT NULL,
      final_code TEXT,
      total_time_sec INTEGER,
      compilation_attempts INTEGER DEFAULT 0,
      wa_count INTEGER DEFAULT 0,
      tle_count INTEGER DEFAULT 0,
      rewrite_count INTEGER DEFAULT 0,
      hesitation_count INTEGER DEFAULT 0,
      style_signals TEXT DEFAULT '[]',
      status TEXT DEFAULT 'pending',
      submitted_at TEXT DEFAULT (datetime('now')),
      telemetry_json TEXT,
      fingerprint_json TEXT,
      reflection TEXT
    );

    CREATE TABLE IF NOT EXISTS dna_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER UNIQUE REFERENCES dna_sessions(id),
      cf_handle TEXT NOT NULL,
      problem_name TEXT,
      style_summary TEXT,
      struggle_points TEXT,
      pivot_analysis TEXT,
      growth_plan TEXT,
      dna_axes TEXT,
      raw_llm_response TEXT,
      llm_model TEXT DEFAULT 'deterministic-v1',
      tokens_used INTEGER DEFAULT 0,
      generated_at TEXT DEFAULT (datetime('now')),
      fingerprint TEXT,
      socratic_question TEXT,
      micro_drill TEXT,
      provider TEXT DEFAULT 'deterministic',
      deterministic INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS dna_profile (
      cf_handle TEXT PRIMARY KEY,
      total_sessions INTEGER DEFAULT 0,
      avg_speed_score REAL DEFAULT 50,
      avg_accuracy_score REAL DEFAULT 50,
      avg_cleanliness_score REAL DEFAULT 50,
      avg_resilience_score REAL DEFAULT 50,
      dominant_style TEXT,
      top_merits TEXT DEFAULT '[]',
      top_demerits TEXT DEFAULT '[]',
      growth_trajectory TEXT DEFAULT '[]',
      last_updated TEXT DEFAULT (datetime('now'))
    );
  `);

  ensureColumn(db, 'dna_reports', 'fingerprint', 'TEXT');
  ensureColumn(db, 'dna_reports', 'socratic_question', 'TEXT');
  ensureColumn(db, 'dna_reports', 'micro_drill', 'TEXT');
  ensureColumn(db, 'dna_reports', 'provider', 'TEXT');
  ensureColumn(db, 'dna_reports', 'deterministic', 'INTEGER');
  initHarness(db);

  console.log('[DNA] Pipeline initialized.');
}

function selectKey(userProvidedKey) {
  if (userProvidedKey) return { keyValue: userProvidedKey, poolId: null };

  db.prepare(`
    UPDATE api_key_pool
    SET requests_today = 0, tokens_today = 0, last_reset_date = date('now')
    WHERE last_reset_date < date('now') AND is_active = 1
  `).run();

  const key = db.prepare(`
    SELECT id, key_value, requests_today
    FROM api_key_pool
    WHERE is_active = 1 AND requests_today < 1400
    ORDER BY requests_today ASC
    LIMIT 1
  `).get();

  if (!key) return null;
  return { keyValue: key.key_value, poolId: key.id };
}

function incrementKeyUsage(poolId, tokensUsed) {
  if (!poolId) return;
  db.prepare(`
    UPDATE api_key_pool
    SET requests_today = requests_today + 1, tokens_today = tokens_today + ?
    WHERE id = ?
  `).run(tokensUsed || 0, poolId);
}

const FREE_MONTHLY_LIMIT = 10;

function checkAndDecrementQuota(cfHandle, userOwnKey) {
  if (userOwnKey) return { allowed: true, remaining: 999 };

  const monthKey = `dna_quota_${new Date().toISOString().slice(0, 7)}`;
  const row = db.prepare(`
    SELECT value FROM user_kv
    WHERE key = ? AND user_id = (SELECT id FROM users WHERE cf_handle = ? LIMIT 1)
  `).get(monthKey, cfHandle);

  const used = row ? parseInt(row.value) : 0;
  const remaining = FREE_MONTHLY_LIMIT - used;
  if (remaining <= 0) return { allowed: false, remaining: 0 };

  const userId = db.prepare(`SELECT id FROM users WHERE cf_handle = ? LIMIT 1`).get(cfHandle)?.id;
  if (userId) {
    db.prepare(`
      INSERT INTO user_kv (user_id, key, value, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = datetime('now')
    `).run(userId, monthKey, '1');
  }
  return { allowed: true, remaining: remaining - 1 };
}

function analyzeSessionHeuristics(events) {
  const signals = new Set();
  let hesitationCount = 0;
  let rewriteCount = 0;
  let waCount = 0;
  let tleCount = 0;
  const edits = (Array.isArray(events) ? events : []).filter(e => e && e.event === 'edit').sort((a, b) => a.timestamp - b.timestamp);
  const testRuns = (Array.isArray(events) ? events : []).filter(e => e && e.event === 'test_run');
  const testResults = (Array.isArray(events) ? events : []).filter(e => e && e.event === 'test_result');
  const codeLengths = edits.map(e => Number(e.code_length)).filter(l => Number.isFinite(l) && l > 0);
  const compilationAttempts = testRuns.length;

  for (let i = 1; i < edits.length; i++) {
    const gapSec = (edits[i].timestamp - edits[i - 1].timestamp) / 1000;
    if (gapSec > 120) {
      hesitationCount++;
      if (gapSec > 600) signals.add('deep-thinker');
    }
  }

  for (let i = 1; i < codeLengths.length; i++) {
    const prevLen = codeLengths[i - 1];
    const curLen = codeLengths[i];
    if (prevLen > 100 && curLen < prevLen * 0.8) rewriteCount++;
  }

  testResults.forEach(e => {
    const v = normalizeVerdict(e.verdict);
    if (v === 'WA') waCount++;
    if (v === 'TLE') tleCount++;
  });

  const totalTimeSec = edits.length > 1
    ? (edits[edits.length - 1].timestamp - edits[0].timestamp) / 1000
    : 0;

  if (tleCount >= 2) signals.add('brute-forcer');
  if (waCount >= 4) signals.add('panic-submitter');
  if (rewriteCount >= 3) signals.add('refactorer');
  if (hesitationCount >= 2 && waCount <= 1) signals.add('methodical-planner');
  if (rewriteCount <= 1 && compilationAttempts <= 2) signals.add('incremental-builder');
  if (totalTimeSec < 600 && waCount <= 1 && compilationAttempts <= 2) signals.add('fast-solver');
  if (hesitationCount === 0 && compilationAttempts >= 5) signals.add('trial-and-error');

  const speedScore = Math.max(0, Math.min(100, 100 - Math.floor(totalTimeSec / 60)));
  const accuracyScore = Math.max(0, Math.min(100, 100 - waCount * 15 - tleCount * 10));
  const cleanlinessScore = Math.max(0, Math.min(100, 100 - rewriteCount * 20));
  const resilienceScore = Math.max(0, Math.min(100, 50 + (waCount > 0 && testResults.some(e => normalizeVerdict(e.verdict) === 'AC') ? 30 : 0) - hesitationCount * 5));

  return {
    styleSignals: Array.from(signals),
    hesitationCount,
    rewriteCount,
    waCount,
    tleCount,
    compilationAttempts,
    totalTimeSec,
    dnaAxes: { speed: speedScore, accuracy: accuracyScore, cleanliness: cleanlinessScore, resilience: resilienceScore }
  };
}

function buildDeterministicReport(fingerprint, heuristics, bundle, passiveEvents) {
  const planner = buildDeterministicPlanner(fingerprint);
  const f = fingerprint;
  const local = fingerprint.local_test_runs || bundle.local_test_runs;
  const failed = local.CE + local.WA + local.TLE + local.RE;
  const mins = Math.round((bundle.duration_ms || 0) / 60000);
  const stuckMs = bundle.npsm_state_durations_ms?.STUCK || 0;
  const editorialCount = (bundle.help_signals?.editorial_used || 0) +
    passiveEvents.filter(e => /editorial|solution|peek|hint/i.test(String(e.event_type || ''))).length;

  const strugglePoints = [];
  if (failed > 0) {
    strugglePoints.push({
      timestamp: `${mins} min`,
      issue: 'Local verdict failures',
      explanation: `Recorded ${local.WA} WA, ${local.TLE} TLE, ${local.RE} RE and ${local.CE} CE across ${local.total} local test results.`
    });
  }
  if (f.thrash_index >= 0.35) {
    strugglePoints.push({
      timestamp: `${mins} min`,
      issue: 'Implementation churn',
      explanation: `Thrash index ${f.thrash_index} with ${bundle.u_turn_count} undo turns/rewrites in ${bundle.edit_count} edits.`
    });
  }
  if (f.red_score >= 0.35) {
    strugglePoints.push({
      timestamp: `${mins} min`,
      issue: 'Repeated error loop',
      explanation: `Repeated error density reached ${f.red_score}; the same failure class recurred.`
    });
  }
  if (f.tilt_score >= 0.35) {
    strugglePoints.push({
      timestamp: `${mins} min`,
      issue: 'Tilt pressure',
      explanation: `Tilt score ${f.tilt_score} driven by submit bursts, stuck time or external-answer checks.`
    });
  }
  if (stuckMs >= 120000) {
    strugglePoints.push({
      timestamp: `${mins} min`,
      issue: 'Long stuck interval',
      explanation: `About ${Math.round(stuckMs / 60000)} minutes were spent in the STUCK state without productive edits.`
    });
  }

  const growthPlan = [
    { title: 'Apply the micro-drill', detail: planner.micro_drill },
    {
      title: 'Tighten hypothesis loops',
      detail: f.red_score >= 0.4
        ? 'After each failing test, state one falsifiable cause before editing again.'
        : 'Run the smallest counterexample for each hypothesis before expanding the implementation.'
    },
    {
      title: 'Protect planning time',
      detail: f.planning_ratio < 0.08
        ? 'Write the invariant, edge cases and complexity target before the first edit.'
        : 'Keep the current upfront planning habit and verify it against post-AC elapsed time.'
    }
  ];

  const isAC = bundle.final_verdict === 'AC';
  return {
    styleSummary: `Archetype: ${f.archetype}. Planning ${f.planning_ratio}, thrash ${f.thrash_index}, RED ${f.red_score}, tilt ${f.tilt_score} over ${mins} minutes.`,
    strugglePoints,
    pivotAnalysis: isAC
      ? `The session converged to AC with ${local.total} local test result(s) and ${bundle.submit_burst_count} submit burst(s).`
      : `The session ended without a verified AC after ${local.total} local test result(s); the next step is to isolate one failing case.`,
    growthPlan,
    merit: f.archetype === 'Architect'
      ? 'Strong upfront planning translated into a clear implementation path.'
      : 'Maintained enough telemetry discipline to keep the failure loop observable.',
    demerit: f.bottleneck_diagnosis,
    root_cause: planner.root_cause,
    socratic_question: planner.socratic_question,
    micro_drill: planner.micro_drill,
    fingerprint: f,
    deterministic: true,
    editorial_used: editorialCount > 0
  };
}

function updateDNAProfile(cfHandle, report, dnaAxes) {
  try {
    const existing = db.prepare(`SELECT * FROM dna_profile WHERE cf_handle = ?`).get(cfHandle);
    if (!existing) {
      db.prepare(`
        INSERT INTO dna_profile (cf_handle, total_sessions, avg_speed_score, avg_accuracy_score, avg_cleanliness_score, avg_resilience_score, dominant_style, top_merits, top_demerits, growth_trajectory)
        VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        cfHandle,
        dnaAxes.speed, dnaAxes.accuracy, dnaAxes.cleanliness, dnaAxes.resilience,
        report.styleSummary?.slice(0, 80) || '',
        JSON.stringify([report.merit || '']),
        JSON.stringify([report.demerit || '']),
        JSON.stringify([{ date: new Date().toISOString().slice(0, 10), speed: dnaAxes.speed, accuracy: dnaAxes.accuracy }])
      );
    } else {
      const n = existing.total_sessions;
      const newSpeed = ((existing.avg_speed_score * n) + dnaAxes.speed) / (n + 1);
      const newAccuracy = ((existing.avg_accuracy_score * n) + dnaAxes.accuracy) / (n + 1);
      const newCleanliness = ((existing.avg_cleanliness_score * n) + dnaAxes.cleanliness) / (n + 1);
      const newResilience = ((existing.avg_resilience_score * n) + dnaAxes.resilience) / (n + 1);
      const merits = JSON.parse(existing.top_merits || '[]');
      const demerits = JSON.parse(existing.top_demerits || '[]');
      if (report.merit) merits.unshift(report.merit);
      if (report.demerit) demerits.unshift(report.demerit);
      const trajectory = JSON.parse(existing.growth_trajectory || '[]');
      trajectory.push({ date: new Date().toISOString().slice(0, 10), speed: Math.round(dnaAxes.speed), accuracy: Math.round(dnaAxes.accuracy) });
      db.prepare(`
        UPDATE dna_profile SET
          total_sessions = total_sessions + 1,
          avg_speed_score = ?, avg_accuracy_score = ?,
          avg_cleanliness_score = ?, avg_resilience_score = ?,
          top_merits = ?, top_demerits = ?,
          growth_trajectory = ?,
          last_updated = datetime('now')
        WHERE cf_handle = ?
      `).run(
        Math.round(newSpeed), Math.round(newAccuracy),
        Math.round(newCleanliness), Math.round(newResilience),
        JSON.stringify(merits.slice(0, 20)),
        JSON.stringify(demerits.slice(0, 20)),
        JSON.stringify(trajectory.slice(-50)),
        cfHandle
      );
    }
  } catch (e) {
    console.error('[DNA] Profile update error:', e.message);
  }
}

function buildMetricsForLLM(bundle, fingerprint, passiveEvents) {
  const eventCounts = {};
  for (const e of passiveEvents) {
    const key = String(e.event_type || 'unknown');
    eventCounts[key] = (eventCounts[key] || 0) + 1;
  }
  return {
    problem_name: bundle.problem_name,
    problem_tags: bundle.problem_tags,
    problem_rating: bundle.problem_rating,
    language: bundle.language,
    duration_ms: bundle.duration_ms,
    final_verdict: bundle.final_verdict,
    npsm_state: bundle.npsm_state,
    npsm_state_durations_ms: bundle.npsm_state_durations_ms,
    read_to_first_edit_ms: bundle.read_to_first_edit_ms,
    u_turn_count: bundle.u_turn_count,
    repeated_error_density: bundle.repeated_error_density,
    RED: bundle.RED,
    local_test_runs: bundle.local_test_runs,
    submit_burst_count: bundle.submit_burst_count,
    edit_count: bundle.edit_count,
    hesitation_count: bundle.hesitation_count,
    rewrite_count: bundle.rewrite_count,
    help_signals: bundle.help_signals,
    passive_event_counts: eventCounts,
    fingerprint
  };
}

async function analyzeDNASession(sessionData, userProvidedKey) {
  const cfHandle = sessionData.cfHandle || 'unknown';
  const events = typeof sessionData.sessionEvents === 'string'
    ? JSON.parse(sessionData.sessionEvents || '[]')
    : (sessionData.sessionEvents || []);
  const problemConfig = sessionData.problemConfig || {};
  const heuristics = analyzeSessionHeuristics(events);

  const bundle = deriveBundleFromSession({
    events,
    telemetry: sessionData.telemetry,
    cfHandle,
    problemConfig,
    problemName: sessionData.problemName,
    sessionRow: { problem_name: sessionData.problemName || 'Unknown', cf_handle: cfHandle },
    sessionId: sessionData.telemetry?.session_id,
    finalVerdict: sessionData.finalVerdict,
    source: 'dna-analyze'
  });
  if (Array.isArray(sessionData.passiveEvents) && sessionData.passiveEvents.length) {
    upsertPassiveEvents(db, sessionData.passiveEvents, bundle);
  }
  const matchedPassive = findMatchedPassiveEvents(db, bundle);
  const fingerprint = computeCognitiveFingerprint(bundle, matchedPassive);

  const sessionRow = db.prepare(`
    INSERT INTO dna_sessions (
      cf_handle, problem_name, problem_config, session_events, final_code,
      total_time_sec, compilation_attempts, wa_count, tle_count,
      rewrite_count, hesitation_count, style_signals, status,
      telemetry_json, fingerprint_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'analyzing', ?, ?)
  `).run(
    cfHandle,
    sessionData.problemName || 'Unknown',
    JSON.stringify(problemConfig),
    JSON.stringify(events),
    sessionData.finalCode || '',
    Math.round(bundle.duration_ms / 1000) || Math.round(heuristics.totalTimeSec),
    heuristics.compilationAttempts,
    heuristics.waCount,
    heuristics.tleCount,
    bundle.rewrite_count || heuristics.rewriteCount,
    bundle.hesitation_count || heuristics.hesitationCount,
    JSON.stringify(heuristics.styleSignals),
    JSON.stringify(bundle),
    JSON.stringify(fingerprint)
  );
  const sessionId = sessionRow.lastInsertRowid;

  let config = getLLMConfig(userProvidedKey);
  let poolId = null;
  let quotaRemaining = 10;
  let llmSkipped = null;
  if (!config) {
    const keyInfo = selectKey(userProvidedKey);
    if (keyInfo) {
      config = { provider: 'gemini', apiKey: keyInfo.keyValue, model: process.env.GEMINI_MODEL || 'gemini-1.5-flash' };
      poolId = keyInfo.poolId;
    }
  }
  if (config && !userProvidedKey) {
    const quota = checkAndDecrementQuota(cfHandle, null);
    if (!quota.allowed) {
      config = null;
      poolId = null;
      quotaRemaining = 0;
      llmSkipped = 'quota_exceeded';
    } else {
      quotaRemaining = quota.remaining;
    }
  } else if (userProvidedKey) {
    quotaRemaining = 999;
  }

  let report = null;
  let deterministic = true;
  let provider = 'deterministic';
  let model = 'deterministic-v1';
  let tokensUsed = 0;
  let planner = buildDeterministicPlanner(fingerprint);

  if (config) {
    const outcome = await runTwoStageSocratic({
      fingerprint,
      metrics: buildMetricsForLLM(bundle, fingerprint, matchedPassive),
      handle: cfHandle,
      config
    });
    if (outcome && !outcome.failed && outcome.report) {
      report = outcome.report;
      deterministic = false;
      provider = outcome.provider || config.provider;
      model = outcome.model || config.model;
      tokensUsed = outcome.tokensUsed || 0;
      planner = outcome.planner || planner;
      incrementKeyUsage(poolId, tokensUsed);
    } else if (outcome && outcome.planner) {
      planner = outcome.planner;
      tokensUsed = outcome.tokensUsed || 0;
      incrementKeyUsage(poolId, tokensUsed);
    }
  }

  if (!report) {
    report = buildDeterministicReport(fingerprint, heuristics, bundle, matchedPassive);
    report.root_cause = planner.root_cause;
    report.socratic_question = planner.socratic_question;
    report.micro_drill = planner.micro_drill;
  }
  report.fingerprint = fingerprint;

  const storedPayload = {
    ...report,
    planner_hidden: planner,
    deterministic,
    provider,
    llm_skipped: llmSkipped
  };

  db.prepare(`
    INSERT INTO dna_reports (
      session_id, cf_handle, problem_name, style_summary, struggle_points,
      pivot_analysis, growth_plan, dna_axes, raw_llm_response, llm_model, tokens_used,
      fingerprint, socratic_question, micro_drill, provider, deterministic
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sessionId,
    cfHandle,
    sessionData.problemName || 'Unknown',
    report.styleSummary || '',
    JSON.stringify(report.strugglePoints || []),
    report.pivotAnalysis || '',
    JSON.stringify(report.growthPlan || []),
    JSON.stringify(heuristics.dnaAxes),
    JSON.stringify(storedPayload),
    model,
    tokensUsed,
    JSON.stringify(fingerprint),
    report.socratic_question || '',
    report.micro_drill || '',
    provider,
    deterministic ? 1 : 0
  );
  db.prepare(`UPDATE dna_sessions SET status = 'analyzed' WHERE id = ?`).run(sessionId);
  updateDNAProfile(cfHandle, report, heuristics.dnaAxes);

  let eloUpdates = [];
  let upsolveScheduled = null;
  try {
    const meta = resolveProblemMeta(db, bundle);
    const editorialUsed = (bundle.help_signals?.editorial_used || 0) > 0 ||
      matchedPassive.some(e => /editorial|solution|peek|hint/i.test(String(e.event_type || '')));
    eloUpdates = elo.updateTopicElo(
      cfHandle,
      meta.tags,
      meta.rating || 1200,
      bundle.final_verdict || 'UNKNOWN',
      { editorialUsed, sessionId: `ext:${bundle.session_id}` }
    );
    upsolveScheduled = scheduleUpsolveAfterFail(db, bundle);
  } catch (e) {
    console.error('[DNA] Elo/upsolve update error:', e.message);
  }

  return {
    sessionId,
    deterministic,
    provider,
    model,
    report,
    fingerprint,
    heuristics,
    dnaAxes: heuristics.dnaAxes,
    quotaRemaining,
    styleSignals: heuristics.styleSignals,
    socratic_question: report.socratic_question,
    micro_drill: report.micro_drill,
    eloUpdates,
    upsolveScheduled,
    llmSkipped
  };
}

module.exports = {
  initDNA,
  analyzeDNASession,
  analyzeSessionHeuristics,
  buildDeterministicReport
};
