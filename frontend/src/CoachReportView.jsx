import { useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import ReflectionBox from './ReflectionBox';

const BACKEND = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3002';

function safeParseArray(value) {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeParseObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function CoachReportLoader({ sessionId }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`${BACKEND}/api/coach/report/${sessionId}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load report');
        if (!cancelled) setReport(data.report);
      })
      .catch((err) => {
        if (!cancelled) {
          setReport(null);
          setError(err.message || 'Could not load coach report');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [sessionId, reloadToken]);

  const retry = () => {
    setLoading(true);
    setError(null);
    setReport(null);
    setReloadToken((v) => v + 1);
  };

  if (loading) return (
    <div className="cf-card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
      Generating coach report...
    </div>
  );

  if (error) return (
    <div className="cf-card" style={{ padding: 24, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
      <AlertTriangle size={20} style={{ color: 'var(--icpc-red)' }} />
      <div style={{ color: 'var(--text-dark)', fontSize: 13 }}>{error}</div>
      <button type="button" className="btn btn-outline btn-sm" onClick={retry} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <RefreshCw size={12} /> Retry
      </button>
    </div>
  );

  if (!report) return (
    <div className="cf-card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
      No report available for this session.
    </div>
  );

  const mistakes = safeParseArray(report.diagnosed_mistakes);
  const trend = safeParseObject(report.topic_trend);
  const needsReview = String(trend.status || '').toLowerCase().includes('review');

  return (
    <div className="cf-card" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h2 style={{ fontSize: 21, fontWeight: 800, color: 'var(--text-dark)', margin: 0 }}>{report.headline || 'Coach report'}</h2>
        {report.highlight && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(0,169,0,0.08)', color: 'var(--icpc-green)', padding: '6px 12px', borderRadius: 4, marginTop: 12, fontSize: 13, fontWeight: 600 }}>
            <CheckCircle2 size={15} />
            {report.highlight}
          </div>
        )}
      </div>

      {mistakes.length > 0 && (
        <div>
          <h3 className="text-micro text-muted" style={{ marginBottom: 12 }}>Diagnosed Mistakes</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {mistakes.map((mistake, i) => (
              <div key={i} style={{ background: 'rgba(209,35,42,0.04)', borderLeft: '3px solid var(--icpc-red)', padding: 14, borderRadius: '0 6px 6px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--text-dark)', fontWeight: 700, fontSize: 13 }}>{mistake.issue || 'Issue'}</span>
                  <span className="text-mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>{mistake.timestamp || `#${i + 1}`}</span>
                </div>
                <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: 0, lineHeight: 1.55 }}>{mistake.explanation || ''}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {report.socratic_question && (
        <div style={{ border: '1px solid var(--icpc-gold)', borderRadius: 8, padding: 18, background: 'rgba(240,168,0,0.06)' }}>
          <h3 className="text-micro" style={{ color: 'var(--icpc-gold)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={14} /> Coach's Question
          </h3>
          <p style={{ color: 'var(--text-dark)', fontSize: 15, fontWeight: 500, margin: 0, fontStyle: 'italic', lineHeight: 1.55 }}>
            "{report.socratic_question}"
          </p>
        </div>
      )}

      {trend.tag && (
        <div>
          <h3 className="text-micro text-muted" style={{ marginBottom: 10 }}>Skill Graph Update</h3>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg-code)', border: '1px solid var(--border)', padding: '10px 14px', borderRadius: 6 }}>
            <span className="text-mono text-sm" style={{ color: 'var(--text-dark)' }}>{trend.tag}</span>
            <span className="text-mono text-sm" style={{ color: needsReview ? 'var(--icpc-red)' : 'var(--icpc-green)', fontWeight: 700 }}>{trend.status || '—'}</span>
          </div>
        </div>
      )}

      {report.source === 'dna' && (
        <ReflectionBox
          sessionId={sessionId}
          initialReflection={report.reflection || ''}
          canReflect={Boolean(report.is_ac || report.reflection)}
        />
      )}
    </div>
  );
}

export default function CoachReportView({ sessionId }) {
  if (!sessionId) return (
    <div className="cf-card" style={{ padding: 28, textAlign: 'center' }}>
      <p style={{ color: 'var(--text-dark)', fontSize: 15, fontWeight: 600 }}>No session data yet.</p>
      <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 8 }}>
        Complete a coding session with the VS Code extension to generate your first coach report.
      </p>
    </div>
  );
  return <CoachReportLoader key={sessionId} sessionId={sessionId} />;
}
