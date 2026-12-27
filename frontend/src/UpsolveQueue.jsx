import { useState, useEffect, useCallback } from 'react';
import { Clock, RotateCcw, CheckCircle2, XCircle, ExternalLink, RefreshCw, AlertCircle } from 'lucide-react';

const BACKEND = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3002';

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() > 9000) return 'Graduated';
  return date.toLocaleDateString();
}

export default function UpsolveQueue({ cfHandle }) {
  const [problems, setProblems] = useState([]);
  const [intervals, setIntervals] = useState([3, 7, 21]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await fetch(`${BACKEND}/api/upsolve/all`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || `Could not load upsolve queue (HTTP ${res.status})`);
      const nextIntervals = Array.isArray(data.intervals_days) && data.intervals_days.length > 0 ? data.intervals_days : [3, 7, 21];
      const nowMs = Date.now();
      const decorated = (Array.isArray(data.problems) ? data.problems : []).map((problem) => {
        const stage = Number(problem.review_stage ?? 0);
        const graduated = stage >= nextIntervals.length || String(problem.next_review_at || '').startsWith('9999');
        const dueAt = problem.next_review_at ? new Date(problem.next_review_at).getTime() : 0;
        const due = !graduated && dueAt <= nowMs;
        const overdueDays = due && dueAt ? Math.max(0, Math.floor((nowMs - dueAt) / 86400000)) : 0;
        return { ...problem, _active: !graduated, _isDue: due, _overdueDays: overdueDays };
      });
      setIntervals(nextIntervals);
      setProblems(decorated);
      setError(null);
    } catch (err) {
      setError(err.message || 'Could not load upsolve queue');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled) load(true); });
    return () => { cancelled = true; };
  }, [load, cfHandle]);

  const review = async (problem, outcome) => {
    setBusyId(problem.id);
    setActionMessage(null);
    try {
      const res = await fetch(`${BACKEND}/api/upsolve/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: problem.id, outcome }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || 'Could not record review');
      setActionMessage(
        data.graduated
          ? `${problem.id} graduated from the upsolve queue.`
          : `${problem.id} marked ${outcome === 'pass' ? 'passed' : 'failed'}; next review ${formatDate(data.nextReview)}.`
      );
      await load(true);
    } catch (err) {
      setError(err.message || 'Could not record review');
    } finally {
      setBusyId(null);
    }
  };

  const active = problems.filter((p) => p._active);
  const completed = problems.filter((p) => !p._active);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="cf-card" style={{ padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-dark)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <RotateCcw size={22} color="var(--icpc-blue)" /> Upsolve Queue
            </h2>
            <p style={{ color: 'var(--text-muted)', marginTop: 8, maxWidth: 680, lineHeight: 1.55 }}>
              Spaced-repetition queue for failed problems. Reviews advance after {intervals.join(' / ')} days, then the problem graduates. Passing or failing a review updates its next due date.
            </p>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => load()} disabled={loading} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="cf-card" style={{ borderLeft: '3px solid var(--icpc-red)', display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px' }}>
          <AlertCircle size={16} style={{ color: 'var(--icpc-red)', flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 12, color: 'var(--text-dark)' }}>{error}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => load()}>Retry</button>
        </div>
      )}

      {actionMessage && (
        <div className="cf-card" style={{ borderLeft: '3px solid var(--icpc-green)', padding: '10px 16px', fontSize: 12, color: 'var(--text-dark)' }}>
          {actionMessage}
        </div>
      )}

      {loading ? (
        <div className="cf-card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>Loading your upsolve queue...</div>
      ) : problems.length === 0 ? (
        <div className="cf-card" style={{ padding: 32, textAlign: 'center' }}>
          <p style={{ color: 'var(--text-dark)', fontSize: 15, fontWeight: 600 }}>No problems in the upsolve queue.</p>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 8 }}>
            Failed sessions from the VS Code extension are scheduled here automatically.
          </p>
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
              {active.map((problem) => {
                const stage = Number(problem.review_stage ?? 0);
                const isDue = problem._isDue;
                const overdueDays = problem._overdueDays || 0;
                const busy = busyId === problem.id;
                const problemUrl = `https://codeforces.com/contest/${problem.contest_id}/problem/${problem.problem_index}`;
                return (
                  <div
                    key={problem.id}
                    className="cf-card"
                    style={{
                      padding: 18,
                      marginBottom: 0,
                      border: isDue ? '1px solid var(--icpc-gold)' : '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 12,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div>
                        <div className="text-mono" style={{ color: 'var(--icpc-blue)', fontWeight: 800, fontSize: 16 }}>
                          {problem.id}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-dark)', marginTop: 2 }}>{problem.problem_name || 'Untitled problem'}</div>
                      </div>
                      <span className={`badge ${isDue ? 'badge-gold' : ''}`} style={!isDue ? { background: 'var(--bg-code)', color: 'var(--text-muted)', border: '1px solid var(--border)' } : undefined}>
                        {isDue ? (overdueDays > 0 ? `DUE (${overdueDays}d)` : 'DUE NOW') : 'LEARNING'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Stage {stage}/{intervals.length}</span>
                      <span style={{ fontSize: 11, color: isDue ? 'var(--icpc-gold)' : 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Clock size={12} /> Next review: {formatDate(problem.next_review_at)}
                      </span>
                      {problem.rating > 0 && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Rating {problem.rating}</span>}
                    </div>

                    {Array.isArray(problem.tags) && problem.tags.length > 0 && (
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {problem.tags.slice(0, 4).map((tag) => (
                          <span key={tag} style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)', background: 'var(--bg-code)', border: '1px solid var(--border)', borderRadius: 10, padding: '1px 7px' }}>{tag}</span>
                        ))}
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
                      <button type="button" className="btn btn-success btn-sm" disabled={busy} onClick={() => review(problem, 'pass')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <CheckCircle2 size={13} /> Pass
                      </button>
                      <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => review(problem, 'fail')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--icpc-red)', borderColor: 'var(--icpc-red)' }}>
                        <XCircle size={13} /> Fail
                      </button>
                      <a href={problemUrl} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5, marginLeft: 'auto' }}>
                        Solve <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {completed.length > 0 && (
            <div>
              <div className="text-micro text-muted" style={{ marginBottom: 10 }}>Graduated ({completed.length})</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
                {completed.map((problem) => (
                  <div key={problem.id} className="cf-card" style={{ marginBottom: 0, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, opacity: 0.78 }}>
                    <div>
                      <div className="text-mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-dark)' }}>{problem.id}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{problem.problem_name || 'Graduated problem'}</div>
                    </div>
                    <CheckCircle2 size={16} style={{ color: 'var(--icpc-green)', flexShrink: 0 }} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
