'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const Database = require('better-sqlite3');
const { createCfClient } = require('../cf_client');

const PORT = 3192;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.join(os.tmpdir(), `mycpc-verify-${process.pid}-${Date.now()}.db`);

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function request(method, route, body) {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function waitForHealth(child) {
  let lastErr;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Server exited early with code ${child.exitCode}`);
    try {
      const res = await request('GET', '/api/health');
      if (res.status === 200 && res.data.status === 'OK') return res.data;
    } catch (e) {
      lastErr = e;
    }
    await sleep(150);
  }
  throw new Error(`Server did not become healthy: ${lastErr?.message}`);
}

function makeBundle({ sessionId, contestId, index, verdict, tags, rating, editorial }) {
  const start = Date.parse('2026-12-26T10:00:00.000Z');
  const end = start + 1_650_000;
  return {
    schema_version: 1,
    source: 'vscode-extension',
    session_id: sessionId,
    cf_handle: 'verify_handle',
    problem_id: `${contestId}${index}`,
    problem_name: `Verify Problem ${index}`,
    contest_id: contestId,
    problem_index: index,
    language: 'cpp',
    started_at: new Date(start).toISOString(),
    ended_at: new Date(end).toISOString(),
    duration_ms: 1_650_000,
    final_verdict: verdict,
    npsm_state: 'DRAFTING',
    npsm_state_durations_ms: { READING: 300_000, DRAFTING: 900_000, DEBUGGING: 300_000, THRASHING: 0, STUCK: 150_000 },
    npsm_timeline: [
      { state: 'READING', at_ms: 0, duration_ms: 300_000, reason: 'session_start' },
      { state: 'DRAFTING', at_ms: 300_000, duration_ms: 900_000, reason: 'first_edit' },
      { state: 'DEBUGGING', at_ms: 1_200_000, duration_ms: 300_000, reason: 'local_WA' },
      { state: 'DRAFTING', at_ms: 1_500_000, duration_ms: 120_000, reason: 'local_AC' },
      { state: 'STUCK', at_ms: 1_620_000, duration_ms: 30_000, reason: 'inactivity' }
    ],
    read_to_first_edit_ms: 300_000,
    u_turn_count: 2,
    repeated_error_density: 0.5,
    RED: 0.5,
    repeated_errors: 2,
    local_test_runs: { total: 5, AC: 1, CE: 1, WA: 3, TLE: 0, RE: 0 },
    submit_bursts: [],
    submit_burst_count: 0,
    edit_count: 4,
    hesitation_count: 1,
    rewrite_count: 1,
    problem_tags: tags,
    problem_rating: rating,
    help_signals: { editorial_used: editorial ? 1 : 0, hint_requested: 0 },
    metrics: {
      read_to_first_edit_ms: 300_000,
      u_turn_count: 2,
      repeated_error_density: 0.5,
      RED: 0.5,
      repeated_errors: 2,
      local_test_runs: { total: 5, AC: 1, CE: 1, WA: 3, TLE: 0, RE: 0 },
      submit_bursts: [],
      submit_burst_count: 0,
      edit_count: 4,
      hesitation_count: 1,
      rewrite_count: 1
    }
  };
}

function makeEvents() {
  const start = Date.parse('2026-12-26T10:00:00.000Z');
  const ev = (offsetMs, event, extra = {}) => ({ event, timestamp: start + offsetMs, ...extra });
  return [
    ev(0, 'session_start'),
    ev(300_000, 'edit', { code_length: 20 }),
    ev(600_000, 'edit', { code_length: 180 }),
    ev(750_000, 'test_run'),
    ev(760_000, 'test_result', { verdict: 'CE' }),
    ev(950_000, 'test_result', { verdict: 'WA' }),
    ev(1_050_000, 'edit', { code_length: 70 }),
    ev(1_100_000, 'edit', { code_length: 260 }),
    ev(1_200_000, 'test_run'),
    ev(1_210_000, 'test_result', { verdict: 'WA' }),
    ev(1_260_000, 'test_result', { verdict: 'WA' }),
    ev(1_350_000, 'submit', { verdict: 'WA', submission_id: 1 }),
    ev(1_400_000, 'test_result', { verdict: 'WA' }),
    ev(1_450_000, 'submit', { verdict: 'WA', submission_id: 2 }),
    ev(1_480_000, 'edit', { code_length: 280 }),
    ev(1_500_000, 'test_run'),
    ev(1_510_000, 'test_result', { verdict: 'AC' }),
    ev(1_550_000, 'submit', { verdict: 'AC', submission_id: 3 }),
    ev(1_650_000, 'session_end')
  ];
}

async function verifyCfClient() {
  const cacheDb = new Database(':memory:');
  let fetches = 0;
  const fetchTimes = [];
  const client = createCfClient({
    cacheDb,
    fetchImpl: async (url) => {
      fetches++;
      fetchTimes.push(Date.now());
      return { ok: true, status: 200, json: async () => ({ status: 'OK', result: { url, fetches } }) };
    }
  });
  const first = await client.get('test.cache.endpoint');
  const second = await client.get('test.cache.endpoint');
  assert.strictEqual(fetches, 1, 'second identical CF request must be served from SQLite cache');
  assert.deepStrictEqual(first, second);
  const started = Date.now();
  await Promise.all([1, 2, 3, 4, 5, 6].map(i => client.get(`test.rate.${i}`)));
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 450, `token bucket should pace 6 requests (capacity 4 @4/sec), elapsed=${elapsed}ms`);
  assert.ok(elapsed < 3000, `token bucket pacing unexpectedly slow: ${elapsed}ms`);
  assert.strictEqual(fetches, 7);
  cacheDb.close();
  console.log('PASS CF client cache + token bucket', { elapsed, fetches });
}

async function run() {
  await verifyCfClient();
  const env = {
    ...process.env,
    DATABASE_PATH: DB_PATH,
    PORT: String(PORT),
    NODE_ENV: 'development',
    JWT_SECRET: 'verify-jwt-key-0123456789abcdef0123456789abcdef',
    ADMIN_SECRET: 'verify-admin-key-0123456789abcdef0123456789abcdef',
    CF_ENCRYPTION_KEY: 'verify-cipher-key-0123456789abcdef0123456789abcdef',
    GEMINI_API_KEY: '',
    GOOGLE_API_KEY: '',
    GROQ_API_KEY: '',
    NVIDIA_API_KEY: '',
    NVIDIA_KEY: '',
    NVAPI_KEY: '',
    OLLAMA_ENABLED: 'false',
    OLLAMA_URL: '',
    LLM_PROVIDER: ''
  };
  const backendDir = path.join(__dirname, '..');
  const child = spawn(process.execPath, ['server.js'], { cwd: backendDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', d => { logs += d.toString(); });
  child.stderr.on('data', d => { logs += d.toString(); });

  try {
    const health = await waitForHealth(child);
    assert.strictEqual(health.status, 'OK');
    console.log('PASS health', JSON.stringify(health));

    const start = Date.parse('2026-12-26T10:00:00.000Z');
    const cleanBundle = makeBundle({ sessionId: 'verify-clean-1', contestId: 1900, index: 'A', verdict: 'AC', tags: ['dp'], rating: 1200, editorial: false });
    const editorialBundle = makeBundle({ sessionId: 'verify-editorial-1', contestId: 1900, index: 'C', verdict: 'AC', tags: ['graphs'], rating: 1200, editorial: true });
    const failBundle = makeBundle({ sessionId: 'verify-fail-1', contestId: 1900, index: 'B', verdict: 'WA', tags: ['greedy'], rating: 1200, editorial: false });

    const cleanRes = await request('POST', '/api/harness/ingest', cleanBundle);
    assert.strictEqual(cleanRes.status, 200, JSON.stringify(cleanRes.data));
    assert.strictEqual(cleanRes.data.success, true);
    assert.strictEqual(cleanRes.data.eloUpdates.length, 1);
    assert.strictEqual(cleanRes.data.eloUpdates[0].outcome, 'clean_ac');
    assert.ok(cleanRes.data.eloUpdates[0].delta > 0);
    assert.strictEqual(cleanRes.data.upsolveScheduled, null);
    assert.ok(cleanRes.data.fingerprint.deterministic === true);
    console.log('PASS clean AC Elo', JSON.stringify(cleanRes.data.eloUpdates[0]));

    const editorialPassive = [{
      event_type: 'editorial_opened',
      url: 'https://codeforces.com/blog/entry/1',
      time_spent_ms: 45_000,
      timestamp: start + 1_100_000,
      contest_id: 1900,
      problem_index: 'C'
    }];
    const editorialRes = await request('POST', '/api/harness/ingest', { session: editorialBundle, passive_events: editorialPassive });
    assert.strictEqual(editorialRes.status, 200, JSON.stringify(editorialRes.data));
    assert.strictEqual(editorialRes.data.success, true);
    assert.ok(editorialRes.data.passive_events_matched >= 1, `expected matched passive event, got ${JSON.stringify(editorialRes.data)}`);
    assert.strictEqual(editorialRes.data.eloUpdates[0].outcome, 'editorial_ac');
    assert.ok(editorialRes.data.fingerprint.tilt_score > cleanRes.data.fingerprint.tilt_score);
    console.log('PASS editorial AC Elo', JSON.stringify(editorialRes.data.eloUpdates[0]));

    const failRes = await request('POST', '/api/harness/ingest', { session: failBundle, passive_events: [{ event_type: 'solution_peek', timestamp: start + 1_000_000, contest_id: 1900, problem_index: 'B' }] });
    assert.strictEqual(failRes.status, 200, JSON.stringify(failRes.data));
    assert.strictEqual(failRes.data.eloUpdates[0].outcome, 'fail');
    assert.ok(failRes.data.eloUpdates[0].delta < 0);
    assert.strictEqual(failRes.data.upsolveScheduled, '1900-B');
    console.log('PASS fail Elo', JSON.stringify(failRes.data.eloUpdates[0]), 'upsolve', failRes.data.upsolveScheduled);

    const cleanDelta = cleanRes.data.eloUpdates[0].delta;
    const editorialDelta = editorialRes.data.eloUpdates[0].delta;
    const failDelta = failRes.data.eloUpdates[0].delta;
    assert.ok(cleanDelta > editorialDelta && editorialDelta > failDelta && failDelta < 0,
      `expected clean > editorial > fail, got ${cleanDelta}, ${editorialDelta}, ${failDelta}`);
    console.log('PASS Elo weight ordering', { cleanDelta, editorialDelta, failDelta });

    const repeatRes = await request('POST', '/api/harness/ingest', cleanBundle);
    assert.deepStrictEqual(repeatRes.data.eloUpdates, cleanRes.data.eloUpdates, 'Elo update must be idempotent per session_id');
    console.log('PASS Elo idempotency');

    const events = makeEvents();
    const analyzeRes = await request('POST', '/api/dna/analyze', {
      cfHandle: 'verify_handle',
      problemName: 'Verify Problem A',
      problemConfig: { contestId: 1900, problemIndex: 'A', tags: ['dp'], rating: 1200 },
      sessionEvents: events,
      finalCode: 'int main(){return 0;}',
      finalVerdict: 'AC',
      telemetry: cleanBundle
    });
    assert.strictEqual(analyzeRes.status, 200, JSON.stringify(analyzeRes.data));
    const a = analyzeRes.data;
    assert.ok(!a.error, `analyze error: ${a.error}`);
    assert.strictEqual(a.deterministic, true);
    assert.strictEqual(a.provider, 'deterministic');
    assert.ok(a.fingerprint && typeof a.fingerprint === 'object');
    for (const key of ['planning_ratio', 'thrash_index', 'red_score', 'tilt_score']) {
      assert.strictEqual(typeof a.fingerprint[key], 'number', `${key} must be numeric`);
      assert.ok(a.fingerprint[key] >= 0 && a.fingerprint[key] <= 1, `${key} must be clamped 0..1`);
    }
    assert.ok(a.fingerprint.archetype && a.fingerprint.bottleneck_diagnosis);
    assert.ok(typeof a.socratic_question === 'string' && a.socratic_question.length > 0);
    assert.ok(typeof a.micro_drill === 'string' && a.micro_drill.length > 0);
    assert.ok(a.report && a.report.fingerprint && a.report.socratic_question && a.report.micro_drill);
    assert.strictEqual(a.llmSkipped, null);
    console.log('PASS deterministic DNA analyze', JSON.stringify({
      sessionId: a.sessionId,
      fingerprint: a.fingerprint,
      socratic_question: a.socratic_question,
      micro_drill: a.micro_drill
    }));

    const reportRes = await request('GET', `/api/dna/report/${a.sessionId}`);
    assert.strictEqual(reportRes.status, 200);
    assert.ok(reportRes.data.success);
    assert.ok(reportRes.data.fingerprint.archetype);
    assert.strictEqual(reportRes.data.report.deterministic, true);
    assert.ok(reportRes.data.report.socratic_question);
    assert.ok(!Object.prototype.hasOwnProperty.call(reportRes.data.report.raw_llm_response || {}, 'planner_hidden'), 'hidden planner must not leak');
    console.log('PASS DNA report endpoint');

    const latestRes = await request('GET', '/api/user/latest-session/verify_handle');
    assert.strictEqual(latestRes.status, 200, JSON.stringify(latestRes.data));
    assert.strictEqual(latestRes.data.success, true);
    assert.strictEqual(latestRes.data.sessionId, a.sessionId, 'latest session must resolve analyzed DNA session');
    const latestUnknown = await request('GET', '/api/user/latest-session/no_such_handle_xyz');
    assert.strictEqual(latestUnknown.data.sessionId, null);
    console.log('PASS latest-session DNA lookup', { sessionId: latestRes.data.sessionId });

    const historyRes = await request('GET', '/api/dna/history/verify_handle?limit=5');
    assert.strictEqual(historyRes.status, 200, JSON.stringify(historyRes.data));
    assert.ok(Array.isArray(historyRes.data.history) && historyRes.data.history.length >= 1);
    const historyItem = historyRes.data.history[0];
    assert.ok(historyItem.fingerprint && historyItem.fingerprint.archetype, 'history must include parsed fingerprint');
    assert.ok(historyItem.socratic_question && historyItem.micro_drill, 'history must include Socratic prompt/drill');
    assert.strictEqual(historyItem.deterministic, true);
    console.log('PASS DNA history fingerprint fields');

    const reflectionText = 'I missed the n=1 boundary. I will test edge sizes before coding.';
    const reflectionRes = await request('POST', `/api/dna/reflection/${a.sessionId}`, { reflection: reflectionText });
    assert.strictEqual(reflectionRes.status, 200, JSON.stringify(reflectionRes.data));
    assert.strictEqual(reflectionRes.data.success, true);
    const reflectionReject = await request('POST', `/api/dna/reflection/${a.sessionId}`, { reflection: 'One. Two. Three.' });
    assert.strictEqual(reflectionReject.status, 400, 'reflection longer than two sentences must be rejected');
    const historyAfterReflection = await request('GET', '/api/dna/history/verify_handle?limit=5');
    assert.strictEqual(historyAfterReflection.data.history[0].reflection, reflectionText, 'history must include saved reflection');
    console.log('PASS post-AC reflection persistence');

    const dbCheck = new Database(DB_PATH);

    dbCheck.prepare(`INSERT INTO users (username, password, cf_handle) VALUES (?, ?, ?)`).run('verify_user', 'scrypt$verify-only', 'verify_handle');
    const byokSave = await request('POST', '/api/dna/user-key', { cfHandle: 'verify_handle', geminiKey: 'AIza-verify-secret-key' });
    assert.strictEqual(byokSave.data.success, true, JSON.stringify(byokSave.data));
    const storedKeyRow = dbCheck.prepare(`SELECT value FROM user_kv WHERE key = 'gemini_key'`).get();
    assert.ok(storedKeyRow && storedKeyRow.value.startsWith('v1:'), 'BYOK key must be encrypted at rest with AES-GCM v1 envelope');
    assert.ok(!storedKeyRow.value.includes('AIza-verify-secret-key'), 'plaintext BYOK key must never be stored');
    const quotaAfterKey = await request('GET', '/api/dna/user-quota/verify_handle');
    assert.strictEqual(quotaAfterKey.data.hasByok, true);
    console.log('PASS BYOK key encrypted at rest');
    dbCheck.prepare(`
      INSERT INTO cf_problems (id, contest_id, problem_index, problem_name, rating, tags)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(contest_id, problem_index) DO UPDATE SET
        problem_name = excluded.problem_name, rating = excluded.rating, tags = excluded.tags
    `).run('1900-A', 1900, 'A', 'Verify Problem A', 1400, JSON.stringify(['dp', 'greedy', 'math']));

    const intelRes = await request('GET', '/api/dna/problem-intel?cfHandle=verify_handle&contestId=1900&problemIndex=A&timeLimit=2000&judge=Codeforces');
    assert.strictEqual(intelRes.status, 200, JSON.stringify(intelRes.data));
    assert.strictEqual(intelRes.data.success, true, JSON.stringify(intelRes.data));
    assert.strictEqual(intelRes.data.cfDifficulty, 1400);
    assert.strictEqual(intelRes.data.hasProfile, true);
    assert.ok(intelRes.data.topTags.includes('dp'));
    assert.strictEqual(intelRes.data.predictionBasis, 'personal_history');
    assert.ok(Number.isFinite(intelRes.data.predictedMinutes) && intelRes.data.predictedMinutes >= 5);
    assert.strictEqual(intelRes.data.gmBenchmarkMinutes, null, 'GM benchmark must not be fabricated');
    console.log('PASS problem intel GET personal history', JSON.stringify({
      cfDifficulty: intelRes.data.cfDifficulty,
      yourDifficulty: intelRes.data.yourDifficulty,
      predictedMinutes: intelRes.data.predictedMinutes,
      predictionBasis: intelRes.data.predictionBasis,
      topTags: intelRes.data.topTags
    }));

    const noProfileIntel = await request('GET', '/api/dna/problem-intel?cfHandle=no_such_handle_xyz&contestId=1900&problemIndex=A');
    assert.strictEqual(noProfileIntel.data.success, true);
    assert.strictEqual(noProfileIntel.data.hasProfile, false);
    assert.strictEqual(noProfileIntel.data.predictedMinutes, null, 'no history must yield null prediction');
    assert.strictEqual(noProfileIntel.data.predictionBasis, 'insufficient_data');
    assert.strictEqual(noProfileIntel.data.gmBenchmarkMinutes, null);
    console.log('PASS problem intel no-history honest nulls');

    const missingHandleIntel = await request('GET', '/api/dna/problem-intel?contestId=1900&problemIndex=A');
    assert.strictEqual(missingHandleIntel.data.success, false);
    assert.ok(/cfHandle required/i.test(missingHandleIntel.data.error || ''));

    const routeEventRes = await request('POST', '/api/dna/passive-event', {
      cfHandle: 'verify_handle',
      eventType: 'solution_peek',
      url: 'https://codeforces.com/contest/1900/submission/123456',
      contestId: 1900,
      problemIndex: 'B',
      author: 'some_author',
      verdict: 'AC',
      timestamp: start + 1_200_000,
      sessionId: 'chrome-session-1',
      problemId: '1900B',
      durationMs: 4200
    });
    assert.strictEqual(routeEventRes.status, 200, JSON.stringify(routeEventRes.data));
    assert.strictEqual(routeEventRes.data.success, true, JSON.stringify(routeEventRes.data));
    const storedEvent = dbCheck.prepare(`SELECT * FROM passive_events WHERE session_id = 'chrome-session-1' ORDER BY id DESC LIMIT 1`).get();
    assert.ok(storedEvent, 'passive-event route must persist row');
    assert.strictEqual(storedEvent.event_type, 'solution_peek');
    assert.strictEqual(storedEvent.contest_id, '1900');
    assert.strictEqual(storedEvent.problem_index, 'B');
    assert.strictEqual(storedEvent.occurred_at, start + 1_200_000);
    assert.strictEqual(storedEvent.time_spent_ms, 4200);
    const storedExtra = JSON.parse(storedEvent.extra_data || '{}');
    assert.strictEqual(storedExtra.author, 'some_author');
    assert.strictEqual(storedExtra.verdict, 'AC');
    assert.strictEqual(storedExtra.session_id, 'chrome-session-1');
    console.log('PASS passive-event route persistence', JSON.stringify({ event: storedEvent.event_type, contest: storedEvent.contest_id, index: storedEvent.problem_index }));

    const passiveMatchBundle = makeBundle({ sessionId: 'verify-passive-route-1', contestId: 1900, index: 'B', verdict: 'WA', tags: ['greedy'], rating: 1200, editorial: false });
    const passiveMatchRes = await request('POST', '/api/harness/ingest', { session: passiveMatchBundle });
    assert.strictEqual(passiveMatchRes.status, 200, JSON.stringify(passiveMatchRes.data));
    assert.ok(passiveMatchRes.data.passive_events_matched >= 1, 'standalone passive-event rows must match ingested session within contest/window');
    console.log('PASS passive-event matching from route', { matched: passiveMatchRes.data.passive_events_matched });

    const contestOnlyBundle = makeBundle({ sessionId: 'verify-passive-route-contest', contestId: 1900, index: 'E', verdict: 'AC', tags: ['math'], rating: 1200, editorial: false });
    const contestOnlyEvent = await request('POST', '/api/dna/passive-event', {
      cfHandle: 'verify_handle',
      eventType: 'standings_check',
      url: 'https://codeforces.com/contest/1900/standings',
      contestId: 1900,
      checkCount: 3,
      timestamp: start + 1_250_000
    });
    assert.strictEqual(contestOnlyEvent.data.success, true);
    const contestOnlyRes = await request('POST', '/api/harness/ingest', { session: contestOnlyBundle });
    assert.ok(contestOnlyRes.data.passive_events_matched >= 1, 'contest-only passive rows (no problem_index) should match session');
    console.log('PASS contest-only passive matching', { matched: contestOnlyRes.data.passive_events_matched });
    dbCheck.close();

    const allUpsolve = await request('GET', '/api/upsolve/all');
    const tracked = allUpsolve.data.problems.find(p => p.id === '1900-B');
    assert.ok(tracked, 'failed session problem should be tracked in upsolve');
    assert.ok(Array.isArray(tracked.tags) && tracked.tags.includes('greedy'));

    const r1 = await request('POST', '/api/upsolve/review', { id: '1900-B', outcome: 'pass' });
    assert.strictEqual(r1.data.stageAfter, 1);
    const d1 = (Date.parse(r1.data.nextReview) - Date.now()) / 86400000;
    assert.ok(d1 > 6.9 && d1 < 7.1, `expected 7d interval, got ${d1}`);
    const r2 = await request('POST', '/api/upsolve/review', { id: '1900-B', outcome: 'pass' });
    assert.strictEqual(r2.data.stageAfter, 2);
    const d2 = (Date.parse(r2.data.nextReview) - Date.now()) / 86400000;
    assert.ok(d2 > 20.9 && d2 < 21.1, `expected 21d interval, got ${d2}`);
    const r3 = await request('POST', '/api/upsolve/review', { id: '1900-B', outcome: 'pass' });
    assert.strictEqual(r3.data.graduated, true);
    assert.ok(Date.parse(r3.data.nextReview) > Date.now() + 100 * 365 * 86400000);
    const rf = await request('POST', '/api/upsolve/review', { id: '1900-B', outcome: 'fail' });
    assert.strictEqual(rf.data.stageAfter, 0);
    const df = (Date.parse(rf.data.nextReview) - Date.now()) / 86400000;
    assert.ok(df > 2.9 && df < 3.1, `expected 3d reset interval, got ${df}`);
    console.log('PASS upsolve intervals 3d -> 7d -> 21d -> graduated');

    const coachStart = await request('POST', '/api/coach/session/start', {
      cfHandle: 'verify_handle',
      problemId: '1900A',
      preflight: { hypothesis: 'dp over states' }
    });
    assert.ok(coachStart.data.sessionId, JSON.stringify(coachStart.data));
    await request('POST', '/api/coach/session/end', {
      sessionId: coachStart.data.sessionId,
      outcome: 'WA',
      timeTakenSec: 960,
      hintsUsed: 0,
      editorialUsed: false
    });
    const coachRes = await request('GET', `/api/coach/report/${coachStart.data.sessionId}`);
    assert.ok(coachRes.data.success && coachRes.data.report, JSON.stringify(coachRes.data));
    assert.ok(coachRes.data.report.headline);
    assert.ok(coachRes.data.report.socratic_question);
    assert.ok(JSON.parse(coachRes.data.report.diagnosed_mistakes).length >= 1);
    console.log('PASS deterministic coach pipeline fallback');

    const addRes = await request('POST', '/api/upsolve/add', { contestId: 1901, index: 'D', name: 'Added Problem', rating: 1500, tags: ['trees'] });
    assert.strictEqual(addRes.data.added, true);
    const allAfterAdd = await request('GET', '/api/upsolve/all');
    const added = allAfterAdd.data.problems.find(p => p.id === '1901-D');
    const da = (Date.parse(added.next_review_at) - Date.now()) / 86400000;
    assert.ok(da > 2.9 && da < 3.1, `manual add should be due in 3d, got ${da}`);
    console.log('PASS upsolve manual add 3d');

    console.log('\nALL HARNESS VERIFICATION CHECKS PASSED');
  } catch (e) {
    console.error('\nVERIFICATION FAILED:', e.stack || e.message);
    console.error('\n--- server logs ---\n', logs.slice(-4000));
    process.exitCode = 1;
  } finally {
    try { child.kill(); } catch {}
    await sleep(300);
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(DB_PATH + suffix); } catch {}
    }
  }
}

run();
