'use strict';

const UPSOLVE_INTERVALS_DAYS = [0, 3, 7, 21];
const STUCK_THRESHOLD_MS = 120_000;
const SUBMIT_BURST_GAP_MS = 120_000;

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}

function round3(n) {
  return Math.round(clamp01(n) * 1000) / 1000;
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeVerdict(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toUpperCase().replace(/\s+/g, '_');
  if (!s) return null;
  if (s === 'AC' || s === 'ACCEPTED' || s === 'OK') return 'AC';
  if (s === 'CE' || s === 'COMPILATION_ERROR' || s === 'COMPILE_ERROR') return 'CE';
  if (s === 'WA' || s === 'WRONG_ANSWER') return 'WA';
  if (s === 'TLE' || s === 'TIME_LIMIT_EXCEEDED') return 'TLE';
  if (s === 'RE' || s === 'RUNTIME_ERROR') return 'RE';
  return s;
}

function parseTimestamp(v, fallback = Date.now()) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    if (v > 1e12) return v;
    if (v > 1e9) return v * 1000;
    return fallback;
  }
  if (typeof v === 'string') {
    const d = Date.parse(v);
    if (!Number.isNaN(d)) return d;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return parseTimestamp(n, fallback);
  }
  return fallback;
}

function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function initHarness(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS harness_sessions (
      session_id TEXT PRIMARY KEY,
      cf_handle TEXT NOT NULL,
      problem_id TEXT,
      problem_name TEXT,
      final_verdict TEXT,
      fingerprint_json TEXT NOT NULL,
      bundle_json TEXT NOT NULL,
      ingested_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  ensureColumn(db, 'passive_events', 'session_id', 'TEXT');
  ensureColumn(db, 'passive_events', 'occurred_at', 'INTEGER');
  ensureColumn(db, 'dna_sessions', 'telemetry_json', 'TEXT');
  ensureColumn(db, 'dna_sessions', 'fingerprint_json', 'TEXT');
  ensureColumn(db, 'dna_sessions', 'reflection', 'TEXT');
  ensureColumn(db, 'dna_reports', 'fingerprint', 'TEXT');
  ensureColumn(db, 'dna_reports', 'socratic_question', 'TEXT');
  ensureColumn(db, 'dna_reports', 'micro_drill', 'TEXT');
  ensureColumn(db, 'dna_reports', 'provider', 'TEXT');
  ensureColumn(db, 'dna_reports', 'deterministic', 'INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_passive_events_session ON passive_events(session_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_passive_events_handle ON passive_events(cf_handle)');
}

function normalizeTestRuns(raw) {
  const r = raw || {};
  const out = {
    total: num(r.total, 0),
    AC: num(r.AC, 0),
    CE: num(r.CE, 0),
    WA: num(r.WA, 0),
    TLE: num(r.TLE, 0),
    RE: num(r.RE, 0)
  };
  if (!out.total) out.total = out.AC + out.CE + out.WA + out.TLE + out.RE;
  return out;
}

function normalizeBundle(raw) {
  const b = raw || {};
  const m = b.metrics || {};
  const startedAt = parseTimestamp(b.started_at ?? b.startedAt, Date.now());
  let endedAt = parseTimestamp(b.ended_at ?? b.endedAt, startedAt);
  if (endedAt < startedAt) endedAt = startedAt;
  const durationFromTimes = Math.max(0, endedAt - startedAt);
  const duration = num(b.duration_ms ?? m.duration_ms, durationFromTimes) || durationFromTimes;

  const contestId = b.contest_id ?? b.contestId ?? null;
  const problemIndex = b.problem_index ?? b.problemIndex ?? null;
  const problemId = String(b.problem_id ?? b.problemId ?? (
    contestId !== null && problemIndex !== null && problemIndex !== undefined
      ? `${contestId}${problemIndex}`
      : (b.problem_name || b.problemName || 'unknown')
  ));
  const sessionId = String(b.session_id ?? b.sessionId ?? `${problemId}_${startedAt}`);
  const help = b.help_signals || {};
  const tags = b.problem_tags ?? b.problemTags ?? (Array.isArray(b.problemConfig?.tags) ? b.problemConfig.tags : []);
  const rating = numOrNull(b.problem_rating ?? b.problemRating ?? b.problemConfig?.rating);

  const readMs = numOrNull(b.read_to_first_edit_ms ?? m.read_to_first_edit_ms);
  const repeatedDensityRaw = b.repeated_error_density ?? m.repeated_error_density ?? m.RED ?? 0;

  const timeline = Array.isArray(b.npsm_timeline) ? b.npsm_timeline : [];
  const durationsRaw = b.npsm_state_durations_ms || m.npsm_state_durations_ms || {};
  const states = ['READING', 'DRAFTING', 'DEBUGGING', 'THRASHING', 'STUCK'];
  const hasRawDurations = states.some(s => num(durationsRaw[s] ?? durationsRaw[s.toLowerCase()], 0) > 0);
  const durations = {};
  for (const s of states) {
    let value = hasRawDurations ? num(durationsRaw[s] ?? durationsRaw[s.toLowerCase()], 0) : 0;
    if (!hasRawDurations && timeline.length) {
      for (const t of timeline) {
        if (t && String(t.state || '').toUpperCase() === s) value += num(t.duration_ms, 0);
      }
    }
    durations[s] = value;
  }

  return {
    schema_version: 1,
    source: b.source || 'unknown',
    session_id: sessionId,
    problem_id: problemId,
    problem_name: b.problem_name ?? b.problemName ?? b.name ?? 'Unknown',
    cf_handle: b.cf_handle ?? b.cfHandle ?? 'unknown',
    contest_id: contestId,
    problem_index: problemIndex === null || problemIndex === undefined ? null : String(problemIndex),
    language: b.language ?? null,
    started_at: new Date(startedAt).toISOString(),
    ended_at: new Date(endedAt).toISOString(),
    duration_ms: duration,
    final_verdict: normalizeVerdict(b.final_verdict ?? b.verdict ?? b.finalVerdict),
    npsm_state: String(b.npsm_state || (timeline.length ? timeline[timeline.length - 1].state : 'READING')).toUpperCase(),
    npsm_timeline: timeline,
    npsm_state_durations_ms: durations,
    read_to_first_edit_ms: readMs,
    u_turn_count: num(b.u_turn_count ?? m.u_turn_count, 0),
    repeated_error_density: clamp01(repeatedDensityRaw),
    RED: clamp01(b.RED ?? m.RED ?? repeatedDensityRaw),
    repeated_errors: num(b.repeated_errors ?? m.repeated_errors, 0),
    local_test_runs: normalizeTestRuns(b.local_test_runs || m.local_test_runs),
    submit_bursts: b.submit_bursts ?? m.submit_bursts ?? [],
    submit_burst_count: num(b.submit_burst_count ?? m.submit_burst_count, Array.isArray(b.submit_bursts) ? b.submit_bursts.length : 0),
    edit_count: num(b.edit_count ?? m.edit_count, 0),
    hesitation_count: num(b.hesitation_count ?? m.hesitation_count, 0),
    rewrite_count: num(b.rewrite_count ?? m.rewrite_count, 0),
    code_snapshots_count: num(b.code_snapshots_count, 0),
    problem_tags: Array.isArray(tags) ? tags.map(String) : [],
    problem_rating: rating,
    help_signals: {
      editorial_used: num(help.editorial_used, 0),
      hint_requested: num(help.hint_requested, 0)
    },
    metrics: {
      read_to_first_edit_ms: readMs,
      u_turn_count: num(b.u_turn_count ?? m.u_turn_count, 0),
      repeated_error_density: clamp01(repeatedDensityRaw),
      RED: clamp01(b.RED ?? m.RED ?? repeatedDensityRaw),
      repeated_errors: num(b.repeated_errors ?? m.repeated_errors, 0),
      local_test_runs: normalizeTestRuns(b.local_test_runs || m.local_test_runs),
      submit_bursts: b.submit_bursts ?? m.submit_bursts ?? [],
      submit_burst_count: num(b.submit_burst_count ?? m.submit_burst_count, Array.isArray(b.submit_bursts) ? b.submit_bursts.length : 0),
      edit_count: num(b.edit_count ?? m.edit_count, 0),
      hesitation_count: num(b.hesitation_count ?? m.hesitation_count, 0),
      rewrite_count: num(b.rewrite_count ?? m.rewrite_count, 0)
    }
  };
}

function computeNpsmTimeline(events, startedAt, endedAt) {
  const transitions = [{ state: 'READING', at: startedAt, reason: 'session_start' }];
  let state = 'READING';
  let lastActivity = startedAt;
  let firstEdit = false;
  let lastEditLen = null;
  let prevEditTs = 0;
  let lastEditTs = 0;
  let prevDelta = 0;
  const recentEdits = [];
  const recentFailures = [];
  const recentRewrites = [];

  const emit = (next, at, reason) => {
    if (next === state) return;
    state = next;
    const bounded = Math.min(Math.max(at, startedAt), endedAt);
    if (transitions[transitions.length - 1].state !== next) transitions.push({ state: next, at: bounded, reason });
  };

  for (const e of events) {
    if (!e || typeof e.timestamp !== 'number') continue;
    const ts = e.timestamp;
    if (ts < startedAt || e.event === 'snapshot' || e.event === 'session_start') continue;
    if (ts - lastActivity >= STUCK_THRESHOLD_MS && state !== 'STUCK') emit('STUCK', lastActivity + STUCK_THRESHOLD_MS, 'inactivity_120s');

    if (e.event === 'edit') {
      const len = num(e.code_length, 0);
      const priorEditTs = prevEditTs;
      if (lastEditLen !== null) {
        const delta = len - lastEditLen;
        if (lastEditLen > 100 && len < lastEditLen * 0.8) recentRewrites.push(ts);
        const isReversal = prevDelta !== 0 && delta !== 0 && Math.sign(delta) !== Math.sign(prevDelta) && Math.abs(delta) >= 20 && (ts - lastEditTs) <= 60000;
        if ((lastEditLen > 100 && len < lastEditLen * 0.8) || isReversal) {
          const rw = recentRewrites.filter(t => ts - t <= 120000).length;
          if (state === 'DRAFTING' && rw >= 3) emit('THRASHING', ts, 'rewrite_churn');
          if (state === 'DEBUGGING' && rw >= 2) emit('THRASHING', ts, 'debugging_edit_churn');
        }
        if (delta !== 0) prevDelta = delta;
      }
      lastEditLen = len;
      prevEditTs = lastEditTs;
      lastEditTs = ts;
      recentEdits.push(ts);
      while (recentEdits.length && ts - recentEdits[0] > 60000) recentEdits.shift();
      while (recentRewrites.length && ts - recentRewrites[0] > 120000) recentRewrites.shift();

      if (!firstEdit) {
        firstEdit = true;
        emit('DRAFTING', ts, 'first_edit');
      } else if (state === 'READING' || state === 'STUCK') {
        emit('DRAFTING', ts, 'editing_resumed');
      } else if (state === 'THRASHING') {
        const rf = recentFailures.filter(t => ts - t <= 120000).length;
        if (rf === 0 && recentRewrites.length < 2 && priorEditTs > 0 && ts - priorEditTs > 180000) emit('DRAFTING', ts, 'calmed_down');
      } else if (state === 'DEBUGGING') {
        const rf = recentFailures.filter(t => ts - t <= 120000).length;
        if (rf >= 2) emit('THRASHING', ts, 'debugging_edit_churn_after_repeat_failure');
      }
    } else if (e.event === 'test_result') {
      const verdict = normalizeVerdict(e.verdict);
      if (verdict === 'AC') {
        recentFailures.length = 0;
        emit('DRAFTING', ts, 'local_AC');
      } else if (verdict) {
        recentFailures.push(ts);
        while (recentFailures.length && ts - recentFailures[0] > 120000) recentFailures.shift();
        if (state === 'DEBUGGING' && recentFailures.length >= 2) emit('THRASHING', ts, `repeated_failure_${verdict}_within_120s`);
        else if (state !== 'THRASHING') emit('DEBUGGING', ts, `local_${verdict}`);
      }
    } else if (e.event === 'test_run') {
      if (state === 'STUCK') emit('DEBUGGING', ts, 'resumed_test_run');
      else if (state === 'READING') emit('DRAFTING', ts, 'test_run_without_edit');
    } else if (e.event === 'submit') {
      const verdict = normalizeVerdict(e.verdict);
      if (verdict === 'AC') {
        recentFailures.length = 0;
        emit('DRAFTING', ts, 'cf_AC');
      } else if (verdict) {
        recentFailures.push(ts);
        if (state === 'DEBUGGING' && recentFailures.length >= 2) emit('THRASHING', ts, `repeated_submit_failure_${verdict}_within_120s`);
        else if (state !== 'THRASHING') emit('DEBUGGING', ts, `cf_${verdict}`);
      } else if (state === 'STUCK') {
        emit('DEBUGGING', ts, 'resumed_submit');
      }
    } else if (e.event === 'hint_requested' || e.event === 'editorial_used') {
      if (state === 'STUCK') emit('DRAFTING', ts, 'resumed_after_help');
    }
    lastActivity = ts;
  }

  if (endedAt - lastActivity >= STUCK_THRESHOLD_MS && state !== 'STUCK') emit('STUCK', lastActivity + STUCK_THRESHOLD_MS, 'inactivity_120s_before_end');
  return transitions.map((t, i) => {
    const nextAt = i + 1 < transitions.length ? transitions[i + 1].at : endedAt;
    return { state: t.state, at_ms: Math.max(0, t.at - startedAt), duration_ms: Math.max(0, nextAt - t.at), reason: t.reason };
  });
}

function deriveBundleFromSession(input) {
  const sessionRow = input.sessionRow || {};
  const events = Array.isArray(input.events) ? input.events : [];
  if (input.telemetry) {
    const normalized = normalizeBundle(input.telemetry);
    const editorialEvents = events.filter(e => e && e.event === 'editorial_used').length;
    const hintEvents = events.filter(e => e && e.event === 'hint_requested').length;
    if (editorialEvents > normalized.help_signals.editorial_used) normalized.help_signals.editorial_used = editorialEvents;
    if (hintEvents > normalized.help_signals.hint_requested) normalized.help_signals.hint_requested = hintEvents;
    if (!normalized.cf_handle || normalized.cf_handle === 'unknown') normalized.cf_handle = input.cfHandle || normalized.cf_handle;
    if (!normalized.final_verdict) {
      const last = [...events].reverse().find(e => e && ((e.event === 'test_result' && e.verdict) || (e.event === 'submit' && e.verdict)));
      if (last) normalized.final_verdict = normalizeVerdict(last.verdict);
    }
    if (!normalized.final_verdict && input.finalVerdict) normalized.final_verdict = normalizeVerdict(input.finalVerdict);
    return normalized;
  }

  const config = input.problemConfig || {};
  const sorted = [...events].filter(Boolean).sort((a, b) => num(a.timestamp) - num(b.timestamp));
  const startEvent = sorted.find(e => e.event === 'session_start') || sorted[0];
  let startedAt = startEvent ? num(startEvent.timestamp, Date.now()) : parseTimestamp(sessionRow.submitted_at, Date.now());
  let endedAt = sorted.length ? num(sorted[sorted.length - 1].timestamp, startedAt) : startedAt + num(sessionRow.total_time_sec, 0) * 1000;
  if (endedAt < startedAt) endedAt = startedAt;
  const durationMs = Math.max(endedAt - startedAt, num(sessionRow.total_time_sec, 0) * 1000);

  const edits = sorted.filter(e => e.event === 'edit');
  const testResults = sorted.filter(e => e.event === 'test_result');
  const submits = sorted.filter(e => e.event === 'submit');
  const local = { total: 0, AC: 0, CE: 0, WA: 0, TLE: 0, RE: 0 };
  const seen = new Set();
  let repeated = 0;
  let failures = 0;
  let lastVerdict = null;
  for (const tr of testResults) {
    const v = normalizeVerdict(tr.verdict);
    if (v && ['AC', 'CE', 'WA', 'TLE', 'RE'].includes(v)) {
      local[v]++;
      local.total++;
      lastVerdict = v;
      if (v !== 'AC') {
        failures++;
        if (seen.has(v)) repeated++;
        else seen.add(v);
      }
    }
  }
  let prevLen = null;
  let uTurns = 0;
  let rewrites = 0;
  for (const e of edits) {
    const len = num(e.code_length, 0);
    if (prevLen !== null && prevLen > 100 && len < prevLen * 0.8) {
      rewrites++;
      uTurns++;
    }
    prevLen = len;
  }
  const submitTimes = submits.map(e => num(e.timestamp)).filter(Boolean).sort((a, b) => a - b);
  let bursts = 0;
  let run = 0;
  for (let i = 0; i < submitTimes.length; i++) {
    if (i === 0 || submitTimes[i] - submitTimes[i - 1] >= SUBMIT_BURST_GAP_MS) {
      if (run >= 2) bursts++;
      run = 1;
    } else {
      run++;
    }
  }
  if (run >= 2) bursts++;
  if (lastVerdict === null && submits.length) {
    const lastSubmitWithVerdict = [...submits].reverse().find(s => s.verdict);
    if (lastSubmitWithVerdict) lastVerdict = normalizeVerdict(lastSubmitWithVerdict.verdict);
  }
  if (!lastVerdict && input.finalVerdict) lastVerdict = normalizeVerdict(input.finalVerdict);

  const timeline = computeNpsmTimeline(sorted, startedAt, endedAt);
  const durations = { READING: 0, DRAFTING: 0, DEBUGGING: 0, THRASHING: 0, STUCK: 0 };
  for (const t of timeline) durations[t.state] += t.duration_ms;

  return normalizeBundle({
    schema_version: 1,
    source: input.source || 'dna-session',
    session_id: input.sessionId || `${config.contestId !== undefined ? `${config.contestId}${config.problemIndex || ''}` : (sessionRow.problem_name || 'session')}_${startedAt}`,
    problem_id: config.contestId !== undefined && config.problemIndex !== undefined ? `${config.contestId}${config.problemIndex}` : (sessionRow.problem_name || 'unknown'),
    problem_name: sessionRow.problem_name || input.problemName || 'Unknown',
    cf_handle: input.cfHandle || sessionRow.cf_handle || 'unknown',
    contest_id: config.contestId ?? null,
    problem_index: config.problemIndex ?? null,
    language: input.language || null,
    started_at: new Date(startedAt).toISOString(),
    ended_at: new Date(endedAt).toISOString(),
    duration_ms: durationMs,
    final_verdict: lastVerdict,
    npsm_state: timeline.length ? timeline[timeline.length - 1].state : 'READING',
    npsm_timeline: timeline,
    npsm_state_durations_ms: durations,
    read_to_first_edit_ms: edits.length ? Math.max(0, num(edits[0].timestamp) - startedAt) : null,
    u_turn_count: uTurns,
    repeated_error_density: failures > 0 ? repeated / failures : 0,
    repeated_errors: repeated,
    local_test_runs: local,
    submit_bursts: [],
    submit_burst_count: bursts,
    edit_count: edits.length,
    hesitation_count: num(sessionRow.hesitation_count, 0),
    rewrite_count: rewrites,
    code_snapshots_count: 0,
    problem_tags: Array.isArray(config.tags) ? config.tags : [],
    problem_rating: config.rating ?? null,
    help_signals: {
      editorial_used: sorted.filter(e => e.event === 'editorial_used').length,
      hint_requested: sorted.filter(e => e.event === 'hint_requested').length
    }
  });
}

function computeCognitiveFingerprint(bundle, passiveEvents = []) {
  const b = normalizeBundle(bundle);
  const local = b.local_test_runs;
  const duration = Math.max(1, num(b.duration_ms, 0));
  const planning_ratio = round3(b.read_to_first_edit_ms === null ? 0 : b.read_to_first_edit_ms / duration);

  const failed = local.CE + local.WA + local.TLE + local.RE;
  const failureDensity = local.total > 0 ? failed / local.total : 0;
  const red_score = round3(0.65 * clamp01(b.repeated_error_density) + 0.35 * clamp01(failureDensity));

  const durations = b.npsm_state_durations_ms;
  const thrashRatio = clamp01(durations.THRASHING / duration);
  const edits = Math.max(1, b.edit_count);
  const uTurnCount = Math.max(0, b.u_turn_count);
  const churnRate = clamp01(uTurnCount / Math.max(3, edits));
  const churnMagnitude = clamp01(Math.log1p(uTurnCount) / Math.log1p(8));
  const thrash_index = round3(0.5 * thrashRatio + 0.3 * churnRate + 0.2 * churnMagnitude);

  const stuckRatio = clamp01(durations.STUCK / duration);
  const bursts = num(b.submit_burst_count, Array.isArray(b.submit_bursts) ? b.submit_bursts.length : 0);
  const passiveTypes = (Array.isArray(passiveEvents) ? passiveEvents : []).map(e => String(e.event_type ?? e.eventType ?? e.type ?? '').toLowerCase());
  const editorialEvents = passiveTypes.filter(t => /editorial|solution_peek|solution_open|peek|hint|read_editorial/.test(t)).length;
  const help = b.help_signals || {};
  const editorialUsed = num(help.editorial_used, 0) > 0 || editorialEvents > 0;
  const peekSignal = clamp01((editorialEvents + num(help.editorial_used, 0) + 0.5 * num(help.hint_requested, 0)) / 4);
  const burstSignal = clamp01(bursts / 3);
  const failSignal = clamp01(failed / 5);
  const tilt_score = round3(0.4 * burstSignal + 0.25 * failSignal + 0.2 * stuckRatio + 0.15 * peekSignal);

  let archetype = 'Balanced Builder';
  if (tilt_score >= 0.5) archetype = 'Tilter';
  else if (thrash_index >= 0.5) archetype = 'Thrasher';
  else if (peekSignal >= 0.5) archetype = 'Guided Learner';
  else if (planning_ratio >= 0.3) archetype = 'Architect';
  else if (duration > 0 && duration < 12 * 60 * 1000 && failed <= 1) archetype = 'Sprinter';
  else if (uTurnCount >= 3) archetype = 'Refiner';

  const isAC = b.final_verdict === 'AC';
  let bottleneck_diagnosis;
  if (red_score >= 0.55) {
    bottleneck_diagnosis = 'Error-loop bottleneck: repeated failures consumed attempts before a strategy change.';
  } else if (thrash_index >= 0.55) {
    bottleneck_diagnosis = 'Implementation churn: undo turns and rewrites dominated the convergence loop.';
  } else if (tilt_score >= 0.55) {
    bottleneck_diagnosis = 'Tilt-risk bottleneck: rapid submissions or external help under pressure.';
  } else if (stuckRatio >= 0.3) {
    bottleneck_diagnosis = 'Stuck-loop bottleneck: long inactivity periods interrupted problem-solving momentum.';
  } else if (planning_ratio < 0.05 && failed > 0) {
    bottleneck_diagnosis = 'Thin planning bottleneck: coding started before the invariant or complexity was fixed.';
  } else if (!isAC) {
    bottleneck_diagnosis = 'Execution-gap bottleneck: no verified AC in this session; isolate one failing case next.';
  } else if (peekSignal >= 0.5) {
    bottleneck_diagnosis = 'Editorial-dependence bottleneck: external hints arrived before an independent hypothesis.';
  } else {
    bottleneck_diagnosis = 'No blocking bottleneck detected: planning-to-implementation flow was stable.';
  }

  return {
    planning_ratio,
    thrash_index,
    red_score,
    tilt_score,
    archetype,
    bottleneck_diagnosis,
    deterministic: true,
    npsm_state: b.npsm_state,
    local_test_runs: local,
    passive_events_matched: Array.isArray(passiveEvents) ? passiveEvents.length : 0
  };
}

function normalizePassiveEvent(raw, bundle) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  const eventType = raw.event_type ?? raw.eventType ?? raw.type;
  if (!eventType) return null;
  const extra = {};
  for (const k of ['reader', 'author', 'checkCount', 'readTimeMs', 'timestamp', 'session_id', 'problemId', 'problemName']) {
    if (raw[k] !== undefined) extra[k] = raw[k];
  }
  extra.session_id = bundle.session_id;
  return {
    cf_handle: raw.cf_handle ?? raw.cfHandle ?? bundle.cf_handle ?? 'unknown',
    event_type: String(eventType),
    url: raw.url ?? null,
    time_spent_ms: numOrNull(raw.time_spent_ms ?? raw.timeSpentMs ?? raw.timeSpent ?? raw.time_spent),
    contest_id: raw.contest_id ?? raw.contestId ?? bundle.contest_id ?? null,
    problem_index: raw.problem_index ?? raw.problemIndex ?? bundle.problem_index ?? null,
    extra_data: JSON.stringify(extra),
    session_id: bundle.session_id,
    occurred_at: parseTimestamp(raw.occurred_at ?? raw.timestamp ?? raw.created_at, Date.now())
  };
}

function upsertPassiveEvents(db, passiveEvents, bundle) {
  const events = Array.isArray(passiveEvents) ? passiveEvents : [];
  db.prepare('DELETE FROM passive_events WHERE session_id = ?').run(bundle.session_id);
  let inserted = 0;
  const stmt = db.prepare(`
    INSERT INTO passive_events (cf_handle, event_type, url, time_spent_ms, contest_id, problem_index, extra_data, session_id, occurred_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const raw of events) {
    const e = normalizePassiveEvent(raw, bundle);
    if (!e) continue;
    stmt.run(e.cf_handle, e.event_type, e.url, e.time_spent_ms, e.contest_id === null ? null : String(e.contest_id), e.problem_index, e.extra_data, e.session_id, e.occurred_at);
    inserted++;
  }
  return inserted;
}

function findMatchedPassiveEvents(db, bundle) {
  const rows = db.prepare(`SELECT * FROM passive_events WHERE cf_handle = ? ORDER BY id ASC`).all(bundle.cf_handle);
  const startMs = parseTimestamp(bundle.started_at, Date.now());
  const endMs = parseTimestamp(bundle.ended_at, startMs);
  const windowPad = 30 * 60 * 1000;
  return rows.filter(row => {
    if (row.session_id && row.session_id === bundle.session_id) return true;
    const rowHasProblem = row.problem_index !== null && row.problem_index !== undefined && String(row.problem_index) !== '';
    const bundleHasProblem = bundle.problem_index !== null && bundle.problem_index !== undefined && String(bundle.problem_index) !== '';
    const contestMatches = bundle.contest_id !== null && bundle.contest_id !== undefined &&
      String(row.contest_id) === String(bundle.contest_id) &&
      (!rowHasProblem || !bundleHasProblem || String(row.problem_index) === String(bundle.problem_index));
    if (!contestMatches) return false;
    const ts = numOrNull(row.occurred_at) ?? parseTimestamp(row.created_at, startMs);
    return ts >= startMs - windowPad && ts <= endMs + windowPad;
  }).map(row => {
    let extra = {};
    try { extra = JSON.parse(row.extra_data || '{}'); } catch {}
    return {
      id: row.id,
      cf_handle: row.cf_handle,
      event_type: row.event_type,
      url: row.url,
      time_spent_ms: row.time_spent_ms,
      contest_id: row.contest_id,
      problem_index: row.problem_index,
      session_id: row.session_id,
      occurred_at: row.occurred_at,
      extra_data: extra
    };
  });
}

function ingestHarnessSession(db, rawBundle, passiveEvents = []) {
  const bundle = normalizeBundle(rawBundle);
  const passiveInserted = upsertPassiveEvents(db, passiveEvents, bundle);
  const matched = findMatchedPassiveEvents(db, bundle);
  const fingerprint = computeCognitiveFingerprint(bundle, matched);
  db.prepare(`
    INSERT INTO harness_sessions (session_id, cf_handle, problem_id, problem_name, final_verdict, fingerprint_json, bundle_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      cf_handle = excluded.cf_handle,
      problem_id = excluded.problem_id,
      problem_name = excluded.problem_name,
      final_verdict = excluded.final_verdict,
      fingerprint_json = excluded.fingerprint_json,
      bundle_json = excluded.bundle_json,
      updated_at = datetime('now')
  `).run(
    bundle.session_id,
    bundle.cf_handle,
    bundle.problem_id,
    bundle.problem_name,
    bundle.final_verdict,
    JSON.stringify(fingerprint),
    JSON.stringify(bundle)
  );
  return {
    session_id: bundle.session_id,
    bundle,
    fingerprint,
    passive_events: matched,
    passive_events_inserted: passiveInserted,
    passive_events_matched: matched.length
  };
}

function resolveProblemMeta(db, bundle) {
  const tags = Array.isArray(bundle.problem_tags) ? [...bundle.problem_tags] : [];
  let rating = numOrNull(bundle.problem_rating);
  let name = bundle.problem_name;
  const ids = [];
  if (bundle.contest_id !== null && bundle.problem_index !== null) {
    ids.push(`${bundle.contest_id}-${bundle.problem_index}`);
    ids.push(`${bundle.contest_id}${bundle.problem_index}`);
  }
  if (bundle.problem_id) ids.push(String(bundle.problem_id));
  for (const id of ids) {
    if (!id) continue;
    const row = db.prepare('SELECT problem_name, rating, tags FROM cf_problems WHERE id = ?').get(id);
    if (row) {
      if (tags.length === 0) {
        try { tags.push(...JSON.parse(row.tags || '[]')); } catch {}
      }
      if (rating === null) rating = numOrNull(row.rating);
      if (name === 'Unknown' && row.problem_name) name = row.problem_name;
      break;
    }
  }
  return { tags, rating, problemName: name };
}

function scheduleUpsolveAfterFail(db, bundle) {
  const isAC = bundle.final_verdict === 'AC';
  if (isAC) return null;
  if (bundle.contest_id === null || bundle.problem_index === null || bundle.problem_index === undefined) return null;
  const id = `${bundle.contest_id}-${bundle.problem_index}`;
  const nextReview = new Date(Date.now() + UPSOLVE_INTERVALS_DAYS[1] * 86400000).toISOString();
  const meta = resolveProblemMeta(db, bundle);
  db.prepare(`
    INSERT OR IGNORE INTO upsolve_problems (id, contest_id, problem_index, problem_name, rating, tags, trigger_reason, review_stage, next_review_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, bundle.contest_id, bundle.problem_index, meta.problemName || bundle.problem_name || id, meta.rating || 0, JSON.stringify(meta.tags || []), 'session_fail', nextReview);
  return id;
}

module.exports = {
  initHarness,
  normalizeBundle,
  deriveBundleFromSession,
  computeCognitiveFingerprint,
  computeNpsmTimeline,
  findMatchedPassiveEvents,
  upsertPassiveEvents,
  ingestHarnessSession,
  resolveProblemMeta,
  scheduleUpsolveAfterFail,
  normalizeVerdict,
  parseTimestamp,
  UPSOLVE_INTERVALS_DAYS
};
