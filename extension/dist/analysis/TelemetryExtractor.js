"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TelemetryExtractor = void 0;
const STUCK_THRESHOLD_MS = 120000;
const THRASH_FAILURE_WINDOW_MS = 120000;
const THRASH_REWRITE_WINDOW_MS = 120000;
const THRASH_EDIT_WINDOW_MS = 60000;
const THRASH_EDIT_COUNT = 15;
const SUBMIT_BURST_GAP_MS = 120000;
const U_TURN_FLIP_WINDOW_MS = 60000;
function normalizeVerdict(raw) {
    if (raw === undefined || raw === null)
        return null;
    const text = String(raw).trim();
    if (!text)
        return null;
    const upper = text.toUpperCase().replace(/\s+/g, '_');
    if (upper === 'AC' || upper === 'ACCEPTED' || upper === 'OK')
        return 'AC';
    if (upper === 'CE' || upper === 'COMPILATION_ERROR' || upper === 'COMPILE_ERROR')
        return 'CE';
    if (upper === 'WA' || upper === 'WRONG_ANSWER')
        return 'WA';
    if (upper === 'TLE' || upper === 'TIME_LIMIT_EXCEEDED' || upper === 'TIME_LIMIT_EXCEEDED_ON_TEST')
        return 'TLE';
    if (upper === 'RE' || upper === 'RUNTIME_ERROR')
        return 'RE';
    if (upper === 'PENDING' || upper === 'RUNNING')
        return null;
    return upper;
}
function bucketForVerdict(verdict) {
    if (verdict === 'AC' || verdict === 'CE' || verdict === 'WA' || verdict === 'TLE' || verdict === 'RE')
        return verdict;
    return null;
}
function normalizeLabelForVerdict(verdict) {
    if (!verdict)
        return null;
    return verdict;
}
class TelemetryExtractor {
    static safeProblemId(problemId) {
        const safe = String(problemId || 'unknown').replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '');
        return safe || 'unknown';
    }
    static resolveProblemId(problemConfig, problemName) {
        if (problemConfig && problemConfig.contestId !== undefined && problemConfig.contestId !== null &&
            problemConfig.problemIndex !== undefined && problemConfig.problemIndex !== null &&
            String(problemConfig.problemIndex).trim() !== '') {
            return `${problemConfig.contestId}${String(problemConfig.problemIndex).trim()}`;
        }
        return String(problemName || 'unknown');
    }
    static extract(input) {
        const events = [...(input.events || [])].sort((a, b) => a.timestamp - b.timestamp);
        const snapshots = input.snapshots || [];
        const sessionStartEvent = events.find(e => e.event === 'session_start');
        const startedAt = sessionStartEvent?.timestamp ?? events[0]?.timestamp ?? Date.now();
        const endedAt = Math.max(startedAt, input.endedAt ?? events[events.length - 1]?.timestamp ?? startedAt);
        const problemId = TelemetryExtractor.resolveProblemId(input.problemConfig, input.problemName);
        const cfHandle = input.cfHandle || 'unknown';
        const contestId = input.problemConfig?.contestId ?? null;
        const problemIndex = input.problemConfig?.problemIndex ?? null;
        const edits = events.filter(e => e.event === 'edit');
        const testResults = events.filter(e => e.event === 'test_result');
        const submits = events.filter(e => e.event === 'submit');
        const readToFirstEditMs = edits.length > 0 ? Math.max(0, edits[0].timestamp - startedAt) : null;
        const localTestRuns = { total: 0, AC: 0, CE: 0, WA: 0, TLE: 0, RE: 0 };
        const normalizedTestVerdicts = [];
        for (const tr of testResults) {
            const verdict = normalizeVerdict(tr.verdict);
            const bucket = bucketForVerdict(verdict);
            if (bucket) {
                localTestRuns[bucket]++;
                localTestRuns.total++;
                normalizedTestVerdicts.push(bucket);
            }
        }
        const seenFailureVerdicts = new Set();
        let repeatedErrors = 0;
        for (const verdict of normalizedTestVerdicts) {
            if (verdict === 'AC')
                continue;
            if (seenFailureVerdicts.has(verdict))
                repeatedErrors++;
            else
                seenFailureVerdicts.add(verdict);
        }
        const failureCount = normalizedTestVerdicts.filter(v => v !== 'AC').length;
        const repeatedErrorDensity = failureCount > 0 ? Math.round((repeatedErrors / failureCount) * 10000) / 10000 : 0;
        const uTurnCount = TelemetryExtractor.computeUTurnCount(edits);
        const submitTimes = submits.map(e => e.timestamp).sort((a, b) => a - b);
        const submitBursts = [];
        let burstStart = 0;
        let burstCount = 0;
        let lastSubmitTs = 0;
        for (let i = 0; i < submitTimes.length; i++) {
            const ts = submitTimes[i];
            if (burstCount === 0) {
                burstStart = ts;
                burstCount = 1;
            }
            else if (ts - lastSubmitTs < SUBMIT_BURST_GAP_MS) {
                burstCount++;
            }
            else {
                if (burstCount >= 2)
                    submitBursts.push({ start_ms: burstStart - startedAt, end_ms: lastSubmitTs - startedAt, count: burstCount });
                burstStart = ts;
                burstCount = 1;
            }
            lastSubmitTs = ts;
        }
        if (burstCount >= 2)
            submitBursts.push({ start_ms: burstStart - startedAt, end_ms: lastSubmitTs - startedAt, count: burstCount });
        const timeline = TelemetryExtractor.buildTimeline(events, startedAt, endedAt);
        const npsmStateCounts = { READING: 0, DRAFTING: 0, DEBUGGING: 0, THRASHING: 0, STUCK: 0 };
        const npsmStateDurations = { READING: 0, DRAFTING: 0, DEBUGGING: 0, THRASHING: 0, STUCK: 0 };
        for (const t of timeline) {
            npsmStateCounts[t.state]++;
            npsmStateDurations[t.state] += t.duration_ms;
        }
        const finalVerdict = TelemetryExtractor.deriveFinalVerdict(events, input.finalVerdict);
        const hesitations = TelemetryExtractor.computeHesitationCount(edits);
        const metrics = {
            read_to_first_edit_ms: readToFirstEditMs,
            u_turn_count: uTurnCount,
            repeated_error_density: repeatedErrorDensity,
            RED: repeatedErrorDensity,
            repeated_errors: repeatedErrors,
            local_test_runs: localTestRuns,
            submit_bursts: submitBursts,
            submit_burst_count: submitBursts.length,
            submit_count: submitTimes.length,
            edit_count: edits.length,
            hesitation_count: hesitations,
            rewrite_count: TelemetryExtractor.computeRewriteCount(edits)
        };
        return {
            schema_version: 1,
            source: 'vscode-extension',
            session_id: `${TelemetryExtractor.safeProblemId(problemId)}_${startedAt}`,
            problem_id: problemId,
            problem_name: input.problemName,
            cf_handle: cfHandle,
            contest_id: contestId,
            problem_index: problemIndex,
            language: input.language || null,
            started_at: new Date(startedAt).toISOString(),
            ended_at: new Date(endedAt).toISOString(),
            duration_ms: endedAt - startedAt,
            final_verdict: finalVerdict,
            npsm_state: timeline[timeline.length - 1].state,
            npsm_timeline: timeline,
            npsm_state_counts: npsmStateCounts,
            npsm_state_durations_ms: npsmStateDurations,
            metrics,
            read_to_first_edit_ms: readToFirstEditMs,
            u_turn_count: uTurnCount,
            repeated_error_density: repeatedErrorDensity,
            RED: repeatedErrorDensity,
            local_test_runs: localTestRuns,
            submit_bursts: submitBursts,
            submit_burst_count: submitBursts.length,
            code_snapshots_count: snapshots.length,
            problem_tags: Array.isArray(input.problemConfig?.tags) ? input.problemConfig.tags : [],
            problem_rating: typeof input.problemConfig?.rating === 'number' ? input.problemConfig.rating : null,
            help_signals: {
                editorial_used: events.filter(e => e.event === 'editorial_used').length,
                hint_requested: events.filter(e => e.event === 'hint_requested').length
            }
        };
    }
    static currentState(events, now = Date.now()) {
        if (!events || events.length === 0)
            return 'READING';
        const sorted = [...events].sort((a, b) => a.timestamp - b.timestamp);
        const startedAt = sorted[0].timestamp;
        const timeline = TelemetryExtractor.buildTimeline(sorted, startedAt, Math.max(startedAt, now));
        return timeline[timeline.length - 1].state;
    }
    static computeHesitationCount(edits) {
        let count = 0;
        for (let i = 1; i < edits.length; i++) {
            if ((edits[i].timestamp - edits[i - 1].timestamp) > STUCK_THRESHOLD_MS)
                count++;
        }
        return count;
    }
    static computeRewriteCount(edits) {
        let count = 0;
        let prevLen = null;
        for (const e of edits) {
            const len = Number(e.code_length || 0);
            if (prevLen !== null && prevLen > 100 && len < prevLen * 0.80)
                count++;
            prevLen = len;
        }
        return count;
    }
    static computeUTurnCount(edits) {
        let count = 0;
        let prevLen = null;
        let prevDelta = 0;
        let lastEditTs = 0;
        for (const e of edits) {
            const len = Number(e.code_length || 0);
            if (prevLen !== null) {
                const delta = len - prevLen;
                const isRewrite = prevLen > 100 && len < prevLen * 0.80;
                const isReversal = prevDelta !== 0 && delta !== 0 &&
                    Math.sign(delta) !== Math.sign(prevDelta) &&
                    Math.abs(delta) >= 20 &&
                    (e.timestamp - lastEditTs) <= U_TURN_FLIP_WINDOW_MS;
                if (isRewrite || isReversal)
                    count++;
                if (delta !== 0)
                    prevDelta = delta;
            }
            prevLen = len;
            lastEditTs = e.timestamp;
        }
        return count;
    }
    static deriveFinalVerdict(events, explicit) {
        if (explicit !== undefined && explicit !== null)
            return normalizeVerdict(explicit) || normalizeLabelForVerdict(explicit);
        for (let i = events.length - 1; i >= 0; i--) {
            const e = events[i];
            if (e.event === 'submit' && e.verdict) {
                const v = normalizeVerdict(e.verdict);
                if (v)
                    return v;
            }
            if (e.event === 'test_result' && e.verdict) {
                const v = normalizeVerdict(e.verdict);
                if (v)
                    return v;
            }
        }
        return null;
    }
    static buildTimeline(events, startedAt, endedAt) {
        const transitions = [{ state: 'READING', at: startedAt, reason: 'session_start' }];
        let state = 'READING';
        const emit = (next, at, reason) => {
            if (next === state)
                return;
            state = next;
            const boundedAt = Math.min(Math.max(at, startedAt), endedAt);
            const last = transitions[transitions.length - 1];
            if (last.state !== next)
                transitions.push({ state: next, at: boundedAt, reason });
        };
        const currentState = () => state;
        let lastActivityTs = startedAt;
        let hasFirstEdit = false;
        let lastEditLen = null;
        let lastEditTs = 0;
        let prevEditDelta = 0;
        const recentEditTs = [];
        const recentFailureTs = [];
        const recentRewriteTs = [];
        for (const e of events) {
            const ts = e.timestamp;
            if (ts < startedAt)
                continue;
            if (e.event === 'session_start' || e.event === 'snapshot')
                continue;
            if (ts - lastActivityTs >= STUCK_THRESHOLD_MS && currentState() !== 'STUCK') {
                emit('STUCK', lastActivityTs + STUCK_THRESHOLD_MS, 'inactivity_120s');
            }
            if (e.event === 'edit') {
                const len = Number(e.code_length || 0);
                const previousEditTs = lastEditTs;
                if (lastEditLen !== null) {
                    const delta = len - lastEditLen;
                    const isRewrite = lastEditLen > 100 && len < lastEditLen * 0.80;
                    if (isRewrite)
                        recentRewriteTs.push(ts);
                    const isReversal = prevEditDelta !== 0 && delta !== 0 &&
                        Math.sign(delta) !== Math.sign(prevEditDelta) &&
                        Math.abs(delta) >= 20 &&
                        (ts - lastEditTs) <= U_TURN_FLIP_WINDOW_MS;
                    if ((isRewrite || isReversal) && currentState() === 'DRAFTING') {
                        const recentRewrites = recentRewriteTs.filter(t => ts - t <= THRASH_REWRITE_WINDOW_MS).length;
                        if (recentRewrites >= 3)
                            emit('THRASHING', ts, 'rewrite_churn');
                    }
                    if (delta !== 0)
                        prevEditDelta = delta;
                }
                lastEditLen = len;
                lastEditTs = ts;
                recentEditTs.push(ts);
                while (recentEditTs.length && ts - recentEditTs[0] > THRASH_EDIT_WINDOW_MS)
                    recentEditTs.shift();
                while (recentRewriteTs.length && ts - recentRewriteTs[0] > THRASH_REWRITE_WINDOW_MS)
                    recentRewriteTs.shift();
                if (!hasFirstEdit) {
                    hasFirstEdit = true;
                    emit('DRAFTING', ts, 'first_edit');
                }
                else if (currentState() === 'READING' || currentState() === 'STUCK') {
                    emit('DRAFTING', ts, 'editing_resumed');
                }
                else if (currentState() === 'THRASHING') {
                    const recentFailures = recentFailureTs.filter(t => ts - t <= THRASH_FAILURE_WINDOW_MS).length;
                    if (recentFailures === 0 && recentRewriteTs.length < 2 && previousEditTs > 0 && (ts - previousEditTs > 180000)) {
                        emit('DRAFTING', ts, 'calmed_down');
                    }
                }
                else if (currentState() === 'DEBUGGING') {
                    const recentFailures = recentFailureTs.filter(t => ts - t <= THRASH_FAILURE_WINDOW_MS).length;
                    if (recentFailures >= 2 || recentRewriteTs.length >= 2 || recentEditTs.length >= THRASH_EDIT_COUNT) {
                        emit('THRASHING', ts, recentFailures >= 2 ? 'debugging_edit_churn_after_repeat_failure' : 'debugging_edit_churn');
                    }
                }
                else if (currentState() === 'DRAFTING') {
                    if (recentRewriteTs.length >= 3)
                        emit('THRASHING', ts, 'rewrite_churn');
                }
            }
            else if (e.event === 'test_result') {
                const verdict = normalizeVerdict(e.verdict);
                if (verdict === 'AC') {
                    recentFailureTs.length = 0;
                    emit('DRAFTING', ts, 'local_AC');
                }
                else if (verdict) {
                    recentFailureTs.push(ts);
                    while (recentFailureTs.length && ts - recentFailureTs[0] > THRASH_FAILURE_WINDOW_MS)
                        recentFailureTs.shift();
                    if (currentState() === 'DEBUGGING' && recentFailureTs.length >= 2) {
                        emit('THRASHING', ts, `repeated_failure_${verdict}_within_120s`);
                    }
                    else if (currentState() !== 'THRASHING') {
                        emit('DEBUGGING', ts, `local_${verdict}`);
                    }
                }
            }
            else if (e.event === 'test_run') {
                if (currentState() === 'STUCK')
                    emit('DEBUGGING', ts, 'resumed_test_run');
                else if (currentState() === 'READING')
                    emit('DRAFTING', ts, 'test_run_without_edit');
            }
            else if (e.event === 'submit') {
                const verdict = normalizeVerdict(e.verdict);
                if (verdict === 'AC') {
                    recentFailureTs.length = 0;
                    emit('DRAFTING', ts, 'cf_AC');
                }
                else if (verdict) {
                    recentFailureTs.push(ts);
                    while (recentFailureTs.length && ts - recentFailureTs[0] > THRASH_FAILURE_WINDOW_MS)
                        recentFailureTs.shift();
                    if (currentState() === 'DEBUGGING' && recentFailureTs.length >= 2) {
                        emit('THRASHING', ts, `repeated_submit_failure_${verdict}_within_120s`);
                    }
                    else if (currentState() !== 'THRASHING') {
                        emit('DEBUGGING', ts, `cf_${verdict}`);
                    }
                }
                else if (currentState() === 'STUCK') {
                    emit('DEBUGGING', ts, 'resumed_submit');
                }
            }
            else if (e.event === 'hint_requested' || e.event === 'editorial_used') {
                if (currentState() === 'STUCK')
                    emit('DRAFTING', ts, 'resumed_after_help');
            }
            lastActivityTs = ts;
        }
        if (endedAt - lastActivityTs >= STUCK_THRESHOLD_MS && currentState() !== 'STUCK') {
            emit('STUCK', lastActivityTs + STUCK_THRESHOLD_MS, 'inactivity_120s_before_end');
        }
        const lastState = transitions.length ? transitions[transitions.length - 1].state : state;
        if (transitions.length === 0)
            transitions.push({ state: lastState, at: startedAt, reason: 'session_start' });
        const result = [];
        for (let i = 0; i < transitions.length; i++) {
            const current = transitions[i];
            const nextAt = i + 1 < transitions.length ? transitions[i + 1].at : endedAt;
            result.push({
                state: current.state,
                at_ms: Math.max(0, current.at - startedAt),
                duration_ms: Math.max(0, nextAt - current.at),
                reason: current.reason
            });
        }
        return result;
    }
}
exports.TelemetryExtractor = TelemetryExtractor;
//# sourceMappingURL=TelemetryExtractor.js.map