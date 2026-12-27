import { useState, useEffect } from 'react';
import { Dna, AlertCircle, CheckCircle, Clock, RefreshCw, Key, Shield, Brain, Activity, Target, TrendingUp } from 'lucide-react';
import ReflectionBox from './ReflectionBox';

const BACKEND = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3002';

const AXIS_COLORS = {
  speed: 'var(--icpc-blue)',
  accuracy: 'var(--icpc-green)',
  resilience: 'var(--icpc-gold)',
  cleanliness: 'var(--accent-purple)',
};

const FINGERPRINT_METRICS = [
  { key: 'planning_ratio', label: 'Planning Ratio', hint: 'Thinking before first edit' },
  { key: 'thrash_index', label: 'Thrash Index', hint: 'Rewrite / trial-and-error churn' },
  { key: 'red_score', label: 'Repeated Error Density', hint: 'Same failure class repeating' },
  { key: 'tilt_score', label: 'Tilt Score', hint: 'Rush / burst-submit pressure' },
];

function axisColor(value) {
  if (value >= 75) return 'var(--icpc-green)';
  if (value >= 50) return 'var(--icpc-gold)';
  return 'var(--icpc-red)';
}

function safeParse(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function RadarChart({ axes = {} }) {
  const cx = 120;
  const cy = 120;
  const r = 90;
  const labels = [
    { key: 'speed', label: 'Speed', angle: -90 },
    { key: 'accuracy', label: 'Accuracy', angle: -18 },
    { key: 'resilience', label: 'Resilience', angle: 54 },
    { key: 'cleanliness', label: 'Cleanliness', angle: 126 },
  ];
  const toXY = (angle, radius) => ({
    x: cx + radius * Math.cos((angle * Math.PI) / 180),
    y: cy + radius * Math.sin((angle * Math.PI) / 180),
  });
  const gridLevels = [0.25, 0.5, 0.75, 1];
  const dataPoints = labels.map(({ key, angle }) => {
    const raw = Number(axes?.[key] ?? 0);
    const val = Math.max(0, Math.min(100, Number.isFinite(raw) ? raw : 0)) / 100;
    const { x, y } = toXY(angle, val * r);
    return `${x},${y}`;
  });

  return (
    <svg viewBox="0 0 240 240" role="img" aria-label="DNA radar chart" style={{ width: '100%', maxWidth: 220, display: 'block', margin: '0 auto' }}>
      {gridLevels.map((level) => {
        const pts = labels.map(({ angle }) => {
          const { x, y } = toXY(angle, level * r);
          return `${x},${y}`;
        });
        return <polygon key={level} points={pts.join(' ')} fill="none" stroke="var(--border)" strokeWidth="1" />;
      })}
      {labels.map(({ angle }, i) => {
        const end = toXY(angle, r);
        return <line key={i} x1={cx} y1={cy} x2={end.x} y2={end.y} stroke="var(--border)" strokeWidth="1" />;
      })}
      <polygon points={dataPoints.join(' ')} fill="rgba(26, 86, 160, 0.14)" stroke="var(--icpc-blue)" strokeWidth="2" />
      {labels.map(({ key, angle }) => {
        const raw = Number(axes?.[key] ?? 0);
        const val = Math.max(0, Math.min(100, Number.isFinite(raw) ? raw : 0)) / 100;
        const { x, y } = toXY(angle, val * r);
        return <circle key={key} cx={x} cy={y} r="4" fill={AXIS_COLORS[key] || 'var(--icpc-blue)'} />;
      })}
      {labels.map(({ label, angle }, i) => {
        const { x, y } = toXY(angle, r + 18);
        return (
          <text key={i} x={x} y={y} textAnchor="middle" dominantBaseline="middle" fill={AXIS_COLORS[labels[i].key]} fontSize="9" fontFamily="monospace" fontWeight="700">
            {label.toUpperCase()}
          </text>
        );
      })}
    </svg>
  );
}

function AxisBar({ label, value, color }) {
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? Math.max(0, Math.min(100, numeric)) : 0;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
        <span style={{ color: 'var(--text-muted)' }}>{label}</span>
        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color }}>{Number.isFinite(numeric) ? Math.round(numeric) : '\u2014'}</span>
      </div>
      <div style={{ height: 5, background: 'var(--bg-code)', borderRadius: 4 }}>
        <div style={{ height: '100%', width: `${safe}%`, background: color, borderRadius: 4, transition: 'width 0.6s ease' }} />
      </div>
    </div>
  );
}

function GrowthSparkline({ trajectory = [] }) {
  if (!Array.isArray(trajectory) || trajectory.length < 2) return null;
  const vals = trajectory.map((t) => Number(t.accuracy ?? 0)).filter(Number.isFinite);
  if (vals.length < 2) return null;
  const max = Math.max(...vals, 1);
  const min = Math.min(...vals);
  const W = 300;
  const H = 60;
  const points = vals.map((v, i) => {
    const x = (i / (vals.length - 1)) * W;
    const y = H - ((v - min) / (max - min || 1)) * H;
    return `${x},${y}`;
  }).join(' ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Accuracy growth trajectory" style={{ width: '100%', height: 60, display: 'block' }}>
      <polyline points={points} fill="none" stroke="var(--icpc-blue)" strokeWidth="2" />
      <circle cx={vals.length > 1 ? W : 0} cy={H - ((vals[vals.length - 1] - min) / (max - min || 1)) * H} r="4" fill="var(--icpc-blue)" />
    </svg>
  );
}

function MetricBar({ label, hint, value }) {
  const numeric = Number(value);
  const hasValue = Number.isFinite(numeric);
  const pct = hasValue ? Math.round(Math.max(0, Math.min(1, numeric)) * 100) : null;
  const color = !hasValue ? 'var(--text-muted)' : pct >= 65 ? 'var(--icpc-red)' : pct >= 35 ? 'var(--icpc-gold)' : 'var(--icpc-green)';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-dark)' }}>{label}</span>
        <span className="text-mono" style={{ fontSize: 12, fontWeight: 700, color }}>{hasValue ? `${pct}%` : '\u2014'}</span>
      </div>
      <div style={{ height: 6, borderRadius: 4, background: 'var(--bg-code)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${pct ?? 0}%`, background: color, borderRadius: 4, transition: 'width 0.6s ease' }} />
      </div>
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{hint}</span>
    </div>
  );
}

function FingerprintCard({ fingerprint, socraticQuestion, microDrill, provider, deterministic }) {
  const fp = fingerprint && typeof fingerprint === 'object' ? fingerprint : {};
  const hasFingerprint = Boolean(fp.archetype);

  return (
    <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="text-micro text-muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Brain size={14} /> Cognitive Fingerprint
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className="badge badge-gold">{fp.archetype || 'Not enough data'}</span>
          <span className="badge" style={{ background: 'var(--bg-code)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
            {deterministic ? 'Deterministic' : (provider || 'LLM')}
          </span>
        </div>
      </div>

      {!hasFingerprint ? (
        <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
          No cognitive fingerprint stored for this session yet. Complete another tracked session to generate one.
        </div>
      ) : (
        <>
          <div style={{ background: 'var(--bg-code)', borderLeft: '3px solid var(--icpc-blue)', padding: '12px 14px', borderRadius: 4 }}>
            <div className="text-micro text-muted" style={{ marginBottom: 4 }}>Bottleneck Diagnosis</div>
            <div style={{ fontSize: 13, color: 'var(--text-dark)', lineHeight: 1.55 }}>{fp.bottleneck_diagnosis || '\u2014'}</div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
            {FINGERPRINT_METRICS.map((metric) => (
              <MetricBar key={metric.key} label={metric.label} hint={metric.hint} value={fp[metric.key]} />
            ))}
          </div>
        </>
      )}

      {(socraticQuestion || microDrill) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          {socraticQuestion && (
            <div style={{ border: '1px solid var(--icpc-gold)', background: 'rgba(240,168,0,0.06)', borderRadius: 6, padding: '12px 14px' }}>
              <div className="text-micro" style={{ color: 'var(--icpc-gold)', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Target size={13} /> Socratic Question
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-dark)', fontStyle: 'italic', lineHeight: 1.55 }}>{socraticQuestion}</div>
            </div>
          )}
          {microDrill && (
            <div style={{ border: '1px solid var(--icpc-green)', background: 'rgba(0,169,0,0.05)', borderRadius: 6, padding: '12px 14px' }}>
              <div className="text-micro" style={{ color: 'var(--icpc-green)', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Activity size={13} /> Micro Drill
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-dark)', lineHeight: 1.55 }}>{microDrill}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ReportCard({ report, onClick, isSelected }) {
  const axes = safeParse(report.dna_axes, {});
  const signals = Array.isArray(report.style_signals) ? report.style_signals : [];
  const fp = safeParse(report.fingerprint, {});
  const totalMins = report.total_time_sec ? Math.round(report.total_time_sec / 60) : '\u2014';
  const date = report.generated_at ? new Date(report.generated_at).toLocaleDateString() : '';

  return (
    <button
      type="button"
      onClick={onClick}
      className="cf-card"
      style={{
        cursor: 'pointer',
        padding: 14,
        textAlign: 'left',
        width: '100%',
        border: isSelected ? '1px solid var(--icpc-blue)' : '1px solid var(--border)',
        background: isSelected ? 'var(--bg-hover)' : 'var(--bg-card)',
        transition: 'all 0.2s',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--icpc-blue)', fontWeight: 700 }}>
          {report.problem_name || 'Unknown Problem'}
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{date}</div>
      </div>

      {fp.archetype && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className="badge badge-gold" style={{ fontSize: 10 }}>{fp.archetype}</span>
        </div>
      )}

      {report.style_summary && (
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {report.style_summary.length > 120 ? `${report.style_summary.slice(0, 120)}...` : report.style_summary}
        </div>
      )}

      {signals.length > 0 && (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {signals.slice(0, 3).map((signal, i) => (
            <span key={i} style={{ background: 'var(--bg-code)', border: '1px solid var(--border)', color: 'var(--text-secondary)', padding: '2px 7px', borderRadius: 10, fontSize: 10, fontFamily: 'var(--font-mono)' }}>{signal}</span>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11, color: 'var(--text-muted)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Clock size={12} /> {totalMins}m</span>
        {report.wa_count > 0 && <span style={{ color: 'var(--icpc-red)' }}>{report.wa_count} WA</span>}
        {axes.accuracy !== undefined && <span style={{ color: 'var(--icpc-green)' }}>Acc {Math.round(axes.accuracy)}</span>}
      </div>
    </button>
  );
}

function FullReportView({ sessionId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    fetch(`${BACKEND}/api/dna/report/${sessionId}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.error || (json.success === false)) {
          throw new Error(json.error || `Report request failed (HTTP ${res.status})`);
        }
        if (!cancelled) setData(json);
      })
      .catch((err) => {
        if (!cancelled) {
          setData(null);
          setError(err.message || 'Could not load report');
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [sessionId, reloadToken]);

  const retry = () => {
    setLoading(true);
    setError(null);
    setData(null);
    setReloadToken((v) => v + 1);
  };

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <div className="text-mono text-sm text-muted">Loading report...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="cf-card" style={{ padding: 24, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
        <AlertCircle size={24} style={{ color: 'var(--icpc-red)' }} />
        <div style={{ fontSize: 13, color: 'var(--text-dark)' }}>{error}</div>
        <button type="button" className="btn btn-outline btn-sm" onClick={retry}>Retry</button>
      </div>
    );
  }

  if (!data) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <div className="text-mono text-sm text-muted">Report not found.</div>
      </div>
    );
  }

  const report = data.report || {};
  const session = data.session || {};
  const axes = safeParse(report.dna_axes, {});
  const groups = safeParse(report.growth_plan, []);
  const growth = Array.isArray(report.growth_plan) ? report.growth_plan : (Array.isArray(groups) ? groups : []);
  const struggles = Array.isArray(report.struggle_points) ? report.struggle_points : safeParse(report.struggle_points, []);
  const signals = Array.isArray(session.style_signals) ? session.style_signals : safeParse(session.style_signals, []);
  const fingerprint = report.fingerprint || safeParse(session.fingerprint_json, {});
  const raw = report.raw_llm_response && typeof report.raw_llm_response === 'object' ? report.raw_llm_response : {};
  const telemetry = safeParse(session.telemetry_json, {});
  const verdict = String(telemetry.final_verdict || data.verdict || '').toUpperCase();
  const isAccepted = ['AC', 'OK', 'ACCEPTED'].includes(verdict);
  const canReflect = isAccepted || Boolean(session.reflection) || !verdict;
  const totalMins = session.total_time_sec ? Math.round(session.total_time_sec / 60) : '\u2014';

  const stats = [
    { label: 'Solve Time', value: `${totalMins}m`, color: 'var(--icpc-blue)' },
    { label: 'Compilations', value: session.compilation_attempts ?? '\u2014', color: 'var(--text-dark)' },
    { label: 'Wrong Answers', value: session.wa_count ?? '\u2014', color: 'var(--icpc-red)' },
    { label: 'Rewrites', value: session.rewrite_count ?? '\u2014', color: 'var(--icpc-gold)' },
  ];

  const strength = raw.merit || raw.strength;
  const growthArea = raw.demerit || raw.weakness;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-dark)' }}>{session.problem_name || 'Session Report'}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Session #{sessionId}</div>
        </div>
        <span className="badge badge-gold">{report.deterministic ? 'Deterministic analysis' : (report.provider || 'LLM analysis')}</span>
      </div>

      <FingerprintCard
        fingerprint={fingerprint}
        socraticQuestion={report.socratic_question || raw.socratic_question}
        microDrill={report.micro_drill || raw.micro_drill}
        provider={report.provider}
        deterministic={Boolean(report.deterministic)}
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12 }}>
        {stats.map((stat) => (
          <div key={stat.label} className="stat-card" style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'var(--font-mono)', color: stat.color }}>{stat.value}</div>
            <div className="stat-card-label" style={{ marginTop: 4 }}>{stat.label}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) minmax(0, 1fr)', gap: 16 }}>
        <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 0 }}>
          <div className="text-micro text-muted">DNA Radar</div>
          <RadarChart axes={axes} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {Object.entries(axes).map(([key, val]) => (
              <AxisBar key={key} label={key.charAt(0).toUpperCase() + key.slice(1)} value={val} color={axisColor(Number(val))} />
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 0 }}>
            <div className="text-micro text-muted">Thought Process Style</div>
            {signals.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {signals.map((signal, i) => (
                  <span key={i} style={{ background: 'var(--bg-code)', border: '1px solid var(--border)', color: 'var(--text-secondary)', padding: '3px 10px', borderRadius: 16, fontSize: 11, fontFamily: 'var(--font-mono)' }}>{signal}</span>
                ))}
              </div>
            )}
            <div style={{ borderLeft: '3px solid var(--icpc-blue)', paddingLeft: 14, color: 'var(--text-body)', fontSize: 13, lineHeight: 1.7 }}>
              {report.style_summary || 'No style summary stored for this session.'}
            </div>
            {(strength || growthArea) && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                {strength && (
                  <div style={{ background: 'rgba(0,169,0,0.05)', border: '1px solid rgba(0,169,0,0.2)', borderRadius: 6, padding: '10px 12px' }}>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--icpc-green)', marginBottom: 5, display: 'flex', alignItems: 'center', gap: 5 }}><CheckCircle size={12} /> KEY STRENGTH</div>
                    <div style={{ color: 'var(--text-dark)', fontSize: 12, lineHeight: 1.6 }}>{strength}</div>
                  </div>
                )}
                {growthArea && (
                  <div style={{ background: 'rgba(209,35,42,0.05)', border: '1px solid rgba(209,35,42,0.2)', borderRadius: 6, padding: '10px 12px' }}>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--icpc-red)', marginBottom: 5, display: 'flex', alignItems: 'center', gap: 5 }}><AlertCircle size={12} /> GROWTH AREA</div>
                    <div style={{ color: 'var(--text-dark)', fontSize: 12, lineHeight: 1.6 }}>{growthArea}</div>
                  </div>
                )}
              </div>
            )}
          </div>

          {report.pivot_analysis && (
            <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 0 }}>
              <div className="text-micro text-muted">Pivot Analysis</div>
              <div style={{ borderLeft: '3px solid var(--icpc-gold)', paddingLeft: 14, color: 'var(--text-body)', fontSize: 13, lineHeight: 1.7 }}>
                {report.pivot_analysis}
              </div>
            </div>
          )}
        </div>
      </div>

      {Array.isArray(struggles) && struggles.length > 0 && (
        <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 0 }}>
          <div className="text-micro text-muted">Struggle Points</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {struggles.map((sp, i) => (
              <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', background: 'rgba(209,35,42,0.04)', border: '1px solid rgba(209,35,42,0.14)', borderRadius: 6, padding: '10px 12px' }}>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--icpc-red)', background: 'rgba(209,35,42,0.08)', padding: '2px 8px', borderRadius: 4, whiteSpace: 'nowrap', marginTop: 2 }}>{sp.timestamp || `#${i + 1}`}</div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-dark)', marginBottom: 3 }}>{sp.issue || 'Issue'}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{sp.explanation || ''}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {Array.isArray(growth) && growth.length > 0 && (
        <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 0 }}>
          <div className="text-micro text-muted">Personalized Growth Plan</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {growth.map((g, i) => {
              const title = typeof g === 'string' ? g : g.title;
              const detail = typeof g === 'string' ? '' : g.detail;
              return (
                <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', background: 'var(--bg-code)', border: '1px solid var(--border)', borderRadius: 6, padding: '12px 14px' }}>
                  <div style={{ width: 26, height: 26, borderRadius: '50%', background: 'var(--icpc-blue)', color: 'white', fontWeight: 800, fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</div>
                  <div>
                    {title && <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-dark)', marginBottom: 3 }}>{title}</div>}
                    {detail && <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{detail}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ReflectionBox sessionId={sessionId} initialReflection={session.reflection || ''} canReflect={canReflect} />
    </div>
  );
}

export default function DNADashboard({ cfHandle }) {
  const [profile, setProfile] = useState(null);
  const [history, setHistory] = useState([]);
  const [selectedReport, setSelectedReport] = useState(null);
  const [quota, setQuota] = useState(null);
  const [loading, setLoading] = useState(Boolean(cfHandle));
  const [loadError, setLoadError] = useState(null);
  const [geminiKey, setGeminiKey] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [keySaved, setKeySaved] = useState(false);
  const [keyError, setKeyError] = useState(null);
  const [activeTab, setActiveTab] = useState('profile');

  const load = async (silent = false) => {
    if (!cfHandle) return;
    if (!silent) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const [profileRes, historyRes, quotaRes] = await Promise.all([
        fetch(`${BACKEND}/api/dna/profile/${encodeURIComponent(cfHandle)}`).then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) })),
        fetch(`${BACKEND}/api/dna/history/${encodeURIComponent(cfHandle)}?limit=20`).then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) })),
        fetch(`${BACKEND}/api/dna/user-quota/${encodeURIComponent(cfHandle)}`).then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) })),
      ]);
      if (!profileRes.ok || profileRes.data.error) throw new Error(profileRes.data.error || 'Could not load DNA profile');
      if (!historyRes.ok || historyRes.data.error) throw new Error(historyRes.data.error || 'Could not load DNA history');
      setProfile(profileRes.data.profile || null);
      const historyItems = Array.isArray(historyRes.data.history) ? historyRes.data.history : [];
      setHistory(historyItems);
      if (historyItems.length > 0) {
        setSelectedReport((prev) => prev || historyItems[0].session_id);
      }
      setQuota(quotaRes.ok && quotaRes.data.success ? quotaRes.data : null);
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message || 'Could not load DNA dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!cfHandle) return undefined;
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled) load(true); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfHandle]);

  const saveKey = async () => {
    const trimmed = geminiKey.trim();
    if (!trimmed) return;
    setSavingKey(true);
    setKeyError(null);
    setKeySaved(false);
    try {
      const res = await fetch(`${BACKEND}/api/dna/user-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cfHandle, geminiKey: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not save key');
      setKeySaved(true);
      setGeminiKey('');
      await load(true);
    } catch (err) {
      setKeyError(err.message || 'Could not save key');
    } finally {
      setSavingKey(false);
    }
  };

  if (!cfHandle) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <Dna size={32} style={{ color: 'var(--icpc-blue)', marginBottom: 16 }} />
        <div className="text-mono text-muted">Set your Codeforces handle in Settings to view your DNA profile.</div>
      </div>
    );
  }

  const tabs = [
    { id: 'profile', label: 'DNA Profile', icon: Dna },
    { id: 'history', label: 'Session History', icon: Clock },
    { id: 'settings', label: 'API & Privacy', icon: Key },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--border)' }}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              style={{
                padding: '10px 16px', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600,
                display: 'inline-flex', alignItems: 'center', gap: 6,
                background: active ? 'var(--bg-hover)' : 'transparent',
                color: active ? 'var(--icpc-blue)' : 'var(--text-muted)',
                borderBottom: active ? '2px solid var(--icpc-blue)' : '2px solid transparent',
                transition: 'all 0.2s',
              }}
            >
              <Icon size={14} /> {tab.label}
            </button>
          );
        })}
        <button type="button" onClick={() => load()} disabled={loading} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: loading ? 'wait' : 'pointer', padding: '10px 14px' }} title="Refresh DNA data" aria-label="Refresh DNA data">
          <RefreshCw size={13} />
        </button>
      </div>

      <div style={{ padding: 20, overflowY: 'auto', flex: 1 }}>
        {loadError && (
          <div className="cf-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--icpc-red)', display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px' }}>
            <AlertCircle size={16} style={{ color: 'var(--icpc-red)', flexShrink: 0 }} />
            <div style={{ flex: 1, fontSize: 12, color: 'var(--text-dark)' }}>{loadError}</div>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => load()}>Retry</button>
          </div>
        )}

        {activeTab === 'profile' && (
          loading ? (
            <div style={{ textAlign: 'center', padding: 60 }}>
              <div className="text-mono text-muted">Loading DNA profile...</div>
            </div>
          ) : !profile ? (
            <div style={{ textAlign: 'center', padding: 60, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
              <Dna size={40} style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
              <div className="text-mono text-muted">No DNA profile yet. Solve and track a problem from VS Code to build your first report.</div>
              <div style={{ background: 'var(--bg-code)', border: '1px solid var(--border)', borderRadius: 6, padding: '14px 20px', fontSize: 12, color: 'var(--text-secondary)', maxWidth: 520, lineHeight: 1.7 }}>
                Install the myCPC VS Code extension, load a problem through Competitive Companion, solve it, and the local deterministic pipeline will generate your fingerprint automatically on session end.
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 280px) minmax(0, 1fr)', gap: 20 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div className="text-micro text-muted">Cumulative DNA Radar</div>
                  <RadarChart axes={{
                    speed: profile.avg_speed_score,
                    accuracy: profile.avg_accuracy_score,
                    cleanliness: profile.avg_cleanliness_score,
                    resilience: profile.avg_resilience_score,
                  }} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {[
                      ['Speed', profile.avg_speed_score],
                      ['Accuracy', profile.avg_accuracy_score],
                      ['Cleanliness', profile.avg_cleanliness_score],
                      ['Resilience', profile.avg_resilience_score],
                    ].map(([label, val]) => (
                      <AxisBar key={label} label={label} value={val} color={axisColor(Number(val))} />
                    ))}
                  </div>
                </div>
                <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="text-micro text-muted">Sessions Analyzed</div>
                  <div style={{ fontSize: 32, fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'var(--icpc-blue)' }}>
                    {profile.total_sessions ?? 0}
                  </div>
                  {quota && (
                    <div style={{ fontSize: 11, color: quota.hasByok ? 'var(--icpc-green)' : 'var(--text-muted)', background: 'var(--bg-code)', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 10px', lineHeight: 1.5 }}>
                      {quota.hasByok ? 'BYOK key saved (encrypted at rest)' : `${quota.remaining}/${quota.limit} optional LLM analyses left this month; deterministic analysis is always available`}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="text-micro text-muted">All-Time Strengths</div>
                  {(profile.top_merits || []).length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Not enough sessions yet to establish consistent strengths.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {(profile.top_merits || []).slice(0, 5).map((item, i) => (
                        <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: 'rgba(0,169,0,0.05)', border: '1px solid rgba(0,169,0,0.16)', borderRadius: 6, padding: '9px 12px' }}>
                          <CheckCircle size={14} style={{ color: 'var(--icpc-green)', flexShrink: 0, marginTop: 2 }} />
                          <span style={{ fontSize: 12, color: 'var(--text-dark)', lineHeight: 1.5 }}>{item}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="text-micro text-muted">Recurring Growth Areas</div>
                  {(profile.top_demerits || []).length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No recurring growth areas detected yet.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {(profile.top_demerits || []).slice(0, 5).map((item, i) => (
                        <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: 'rgba(209,35,42,0.04)', border: '1px solid rgba(209,35,42,0.14)', borderRadius: 6, padding: '9px 12px' }}>
                          <AlertCircle size={14} style={{ color: 'var(--icpc-red)', flexShrink: 0, marginTop: 2 }} />
                          <span style={{ fontSize: 12, color: 'var(--text-dark)', lineHeight: 1.5 }}>{item}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="text-micro text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><TrendingUp size={13} /> Accuracy Growth Trajectory</div>
                  <GrowthSparkline trajectory={profile.growth_trajectory} />
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Last {(profile.growth_trajectory || []).length} session{(profile.growth_trajectory || []).length === 1 ? '' : 's'}
                  </div>
                </div>
              </div>
            </div>
          )
        )}

        {activeTab === 'history' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 300px) minmax(0, 1fr)', gap: 20 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', maxHeight: '78vh' }}>
              {loading && <div className="text-mono text-muted text-sm">Loading...</div>}
              {!loading && history.length === 0 && (
                <div className="text-mono text-muted text-sm">No sessions analyzed yet.</div>
              )}
              {history.map((r) => (
                <ReportCard
                  key={r.session_id}
                  report={r}
                  onClick={() => setSelectedReport(r.session_id)}
                  isSelected={selectedReport === r.session_id}
                />
              ))}
            </div>
            <div style={{ overflowY: 'auto', maxHeight: '78vh', paddingRight: 4 }}>
              {selectedReport
                ? <FullReportView key={selectedReport} sessionId={selectedReport} />
                : <div className="text-mono text-muted text-sm" style={{ padding: 40, textAlign: 'center' }}>Select a report to view details.</div>}
            </div>
          </div>
        )}

        {activeTab === 'settings' && (
          <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="text-micro text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Key size={13} /> Optional Gemini BYOK</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                The deterministic DNA pipeline runs locally with zero API keys. Add a Gemini API key only if you want optional LLM phrasing for the Socratic question and micro-drill. The key is encrypted at rest with AES-256-GCM and is never returned to the browser.
              </div>
              {quota && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '10px 14px', background: 'var(--bg-code)', borderRadius: 6, border: '1px solid var(--border)' }}>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Current status</span>
                  <span style={{ fontSize: 12, color: quota.hasByok ? 'var(--icpc-green)' : 'var(--icpc-blue)', fontWeight: 600 }}>
                    {quota.hasByok ? 'BYOK active' : `${quota.remaining}/${quota.limit} optional LLM analyses left this month`}
                  </span>
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <input
                  type="password"
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder="AIza... (your Gemini API key)"
                  autoComplete="off"
                  style={{ flex: 1, minWidth: 220, padding: '10px 14px', background: 'var(--bg-code)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-dark)', fontSize: 12, fontFamily: 'var(--font-mono)', outline: 'none' }}
                />
                <button
                  type="button"
                  onClick={saveKey}
                  disabled={savingKey || !geminiKey.trim()}
                  className="btn btn-primary"
                >
                  {savingKey ? 'Saving...' : keySaved ? 'Saved' : 'Save Key'}
                </button>
              </div>
              {keySaved && <div style={{ fontSize: 12, color: 'var(--icpc-green)' }}>Key saved encrypted on the local backend.</div>}
              {keyError && <div style={{ fontSize: 12, color: 'var(--icpc-red)' }}>{keyError}</div>}
            </div>

            <div className="cf-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="text-micro text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Shield size={13} /> Privacy &amp; Data</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                <p>Session telemetry, fingerprints, reports, Elo, and the upsolve queue are stored locally in SQLite on your machine.</p>
                <p>Nothing is uploaded automatically. Cloud sync in this app is limited to explicit UI preference keys after you sign in.</p>
                <p>When you configure an LLM provider, only sanitized session metrics and diagnostics are sent to that provider; remove the key here or from <code>.env</code> to stay fully offline.</p>
                <p>For a full audit, see the repository privacy documentation and review <code>backend/antigravity.db</code> locally. Never commit that database or your <code>.env</code> files.</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
