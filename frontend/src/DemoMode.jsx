import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  Clock,
  Dna,
  Lightbulb,
  Lock,
  Shield,
  Sparkles,
  Target,
} from 'lucide-react';
import { validateHypothesis, validateReflection } from './reflection';
import './demo.css';

const ATHLETE = {
  handle: 'demo_athlete',
  rating: 1842,
  sessionsAnalyzed: 12,
};

const DNA_FINGERPRINT = {
  archetype: 'Balanced Builder',
  summary: 'Steady planner with reliable accuracy and room to make debugging more systematic.',
  bottleneck:
    'Your first drafts are usually close, but THRASHING starts when a failed sample turns into rewrite churn. In the sampled 1915E session you rewrote the same loop three times without a new hypothesis; cap yourself at two rewrites, then re-read the invariant and test a tiny case.',
  axes: [
    {
      key: 'speed',
      label: 'Speed',
      value: 72,
      hint: 'Time from reading the statement to a first complete draft',
    },
    {
      key: 'accuracy',
      label: 'Accuracy',
      value: 81,
      hint: 'First-submit acceptance rate across sampled sessions',
    },
    {
      key: 'resilience',
      label: 'Resilience',
      value: 68,
      hint: 'Recovery after a wrong answer or a failed sample',
    },
    {
      key: 'cleanliness',
      label: 'Cleanliness',
      value: 76,
      hint: 'Low rewrite churn and tidy final edits',
    },
  ],
};

const NPSM_TIMELINE = [
  { stage: 'READING', seconds: 252, tone: 'blue', note: 'Statement, samples, and constraints' },
  { stage: 'DRAFTING', seconds: 708, tone: 'navy', note: 'Invariant and first implementation' },
  { stage: 'DEBUGGING', seconds: 365, tone: 'gold', note: 'Fixing a failed sample with targeted edits' },
  { stage: 'THRASHING', seconds: 150, tone: 'red', note: 'Rewrite churn after repeated failure' },
  { stage: 'SUBMITTED', seconds: 45, tone: 'green', note: 'Final checks and accepted submission' },
];

const NPSM_TOTAL_SECONDS = NPSM_TIMELINE.reduce((sum, item) => sum + item.seconds, 0);

const REVIEW_STAGES = ['3d', '7d', '21d'];

const UPSOLVE_QUEUE = [
  {
    id: '1920C',
    title: 'Partitioning the Array',
    rating: 1300,
    stageIndex: 0,
    nextReview: 'Due today',
    note: 'Sample: missed a gcd edge case when all differences are zero.',
  },
  {
    id: '1857D',
    title: 'Strong Vertices',
    rating: 1400,
    stageIndex: 1,
    nextReview: 'Due in 4 days',
    note: 'Sample: correct reachability idea, slow implementation.',
  },
  {
    id: '1832C',
    title: 'Contrast Value',
    rating: 1200,
    stageIndex: 2,
    nextReview: 'Due in 16 days',
    note: 'Sample: clean greedy reduction.',
  },
  {
    id: '1915E',
    title: 'Romantic Glasses',
    rating: 1300,
    stageIndex: 3,
    nextReview: 'Graduated after 21d review',
    note: 'Sample: passed the 3d, 7d, and 21d reviews.',
  },
];

const COACH_REPORT = {
  headline: 'Your invariant was right; the sign bug and rewrite churn cost you the most time.',
  highlight: 'You found the signed-prefix transformation on your own and earned AC after two targeted fixes.',
  mistakes: [
    {
      tag: 'THRASHING',
      when: '12:40 into the session',
      issue:
        'Rewrote the hash-set loop three times without testing the signed-prefix invariant on a two-element case.',
      fix: 'Before each rewrite, restate the invariant in one sentence and test it on n = 1 and n = 2.',
    },
    {
      tag: 'SIGN_ERROR',
      when: 'Drafting · 1915E',
      issue:
        'Alternated the sign after adding to the prefix sum instead of before, so odd and even positions cancelled incorrectly.',
      fix: 'Write the transformed value for the first three indices on paper before coding.',
    },
    {
      tag: 'BOUNDARY_RUSH',
      when: 'Before AC · 1915E',
      issue:
        'Submitted after one passing sample without checking n = 1, where a single element cannot balance itself.',
      fix: 'Run a 20-second boundary pass: n = 1, all zeros, and strictly alternating values.',
    },
  ],
  socraticQuestion:
    'If flipping the sign before updating the prefix sum breaks the invariant, which smallest array would expose the mistake before you rewrite the whole loop?',
};

const SAMPLE_PROBLEM = {
  id: '1915E',
  title: 'Romantic Glasses',
  rating: 1300,
};

function formatDuration(seconds) {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}m ${String(remainder).padStart(2, '0')}s`;
}

function exitDemo() {
  const url = new URL(window.location.href);
  url.searchParams.delete('demo');
  window.location.href = url.toString();
}

export default function DemoMode() {
  const [hypothesis, setHypothesis] = useState('');
  const [hypothesisError, setHypothesisError] = useState('');
  const [acceptedHypothesis, setAcceptedHypothesis] = useState('');
  const [reflection, setReflection] = useState('');
  const [reflectionError, setReflectionError] = useState('');
  const [savedReflection, setSavedReflection] = useState('');

  const handleHypothesisChange = (event) => {
    setHypothesis(event.target.value);
    if (hypothesisError) setHypothesisError('');
    if (acceptedHypothesis) setAcceptedHypothesis('');
  };

  const handleHypothesisSubmit = (event) => {
    event.preventDefault();
    const result = validateHypothesis(hypothesis);
    if (!result.ok) {
      setHypothesisError(result.error);
      setAcceptedHypothesis('');
      return;
    }
    setHypothesis(result.value);
    setHypothesisError('');
    setAcceptedHypothesis(result.value);
  };

  const handleReflectionChange = (event) => {
    setReflection(event.target.value);
    if (reflectionError) setReflectionError('');
    if (savedReflection) setSavedReflection('');
  };

  const handleReflectionSubmit = (event) => {
    event.preventDefault();
    const result = validateReflection(reflection);
    if (!result.ok) {
      setReflectionError(result.error);
      setSavedReflection('');
      return;
    }
    setReflection(result.value);
    setReflectionError('');
    setSavedReflection(result.value);
  };

  return (
    <div className="demo-shell">
      <header className="demo-topbar">
        <div className="demo-brand">
          <span className="demo-brand-mark" aria-hidden="true">
            <BrainCircuit size={18} />
          </span>
          <div className="demo-brand-copy">
            <span className="demo-brand-name">myCPC</span>
            <span className="demo-brand-sub">Interactive product tour</span>
          </div>
          <span className="demo-pill">Demo mode</span>
        </div>
        <button type="button" className="demo-exit-btn" onClick={exitDemo}>
          Exit Demo
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </header>

      <main className="demo-main">
        <div className="alert alert-warn demo-banner" role="note" aria-label="Demo mode notice">
          <Shield size={17} aria-hidden="true" />
          <p>
            <strong>DEMO MODE · SAMPLE DATA</strong> — not connected to live backend; no Codeforces or LLM calls
          </p>
        </div>

        <section className="cf-card demo-hero" aria-labelledby="demo-athlete-heading">
          <div className="demo-hero-main">
            <div className="demo-avatar" aria-hidden="true">
              DA
            </div>
            <div className="demo-hero-copy">
              <div className="demo-eyebrow">
                <Sparkles size={12} aria-hidden="true" />
                Sample athlete
              </div>
              <h1 id="demo-athlete-heading" className="demo-handle">
                {ATHLETE.handle}
              </h1>
              <p className="demo-hero-sub">A fictional profile used to preview the full myCPC coaching loop.</p>
            </div>
          </div>

          <div className="demo-hero-stats" aria-label="Sample athlete summary">
            <div className="demo-hero-stat">
              <div className="demo-hero-stat-label">Rating</div>
              <div className="demo-hero-stat-value">{ATHLETE.rating}</div>
              <div className="demo-hero-stat-sub">Expert band</div>
            </div>
            <div className="demo-hero-stat">
              <div className="demo-hero-stat-label">Analyzed sessions</div>
              <div className="demo-hero-stat-value">{ATHLETE.sessionsAnalyzed}</div>
              <div className="demo-hero-stat-sub">Sample telemetry</div>
            </div>
          </div>
        </section>

        <div className="demo-grid">
          <section className="cf-card demo-card" aria-labelledby="demo-dna-heading">
            <div className="demo-card-head">
              <h2 id="demo-dna-heading" className="demo-card-title">
                <Dna size={16} aria-hidden="true" />
                DNA fingerprint
              </h2>
              <span className="demo-chip">Sample summary</span>
            </div>

            <div className="demo-archetype">
              <div className="demo-label-sm">Archetype</div>
              <div className="demo-archetype-name">{DNA_FINGERPRINT.archetype}</div>
              <p className="demo-archetype-summary">{DNA_FINGERPRINT.summary}</p>
            </div>

            <div className="demo-bottleneck">
              <div className="demo-bottleneck-label">
                <AlertTriangle size={13} aria-hidden="true" />
                Bottleneck diagnosis
              </div>
              <p>{DNA_FINGERPRINT.bottleneck}</p>
            </div>

            <div className="demo-axis-list">
              {DNA_FINGERPRINT.axes.map((axis) => (
                <div key={axis.key} className="demo-axis">
                  <div className="demo-axis-head">
                    <span className="demo-axis-label">{axis.label}</span>
                    <span className="text-mono demo-axis-value">
                      {axis.value}
                      <span className="demo-axis-max">/100</span>
                    </span>
                  </div>
                  <div
                    className="demo-axis-track"
                    role="progressbar"
                    aria-label={`${axis.label} score`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={axis.value}
                  >
                    <div className={`demo-axis-fill demo-axis-fill--${axis.key}`} style={{ width: `${axis.value}%` }} />
                  </div>
                  <span className="demo-axis-hint">{axis.hint}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="cf-card demo-card" aria-labelledby="demo-npsm-heading">
            <div className="demo-card-head">
              <h2 id="demo-npsm-heading" className="demo-card-title">
                <Clock size={16} aria-hidden="true" />
                NPSM timeline
              </h2>
              <span className="demo-chip text-mono">{formatDuration(NPSM_TOTAL_SECONDS)} total</span>
            </div>
            <p className="demo-card-sub">
              Sample session {SAMPLE_PROBLEM.id} · {SAMPLE_PROBLEM.title}. Stage durations show where the time went.
            </p>
            <div className="demo-timeline-bar" role="img" aria-label="Share of session time by NPSM stage">
              {NPSM_TIMELINE.map((item) => (
                <div
                  key={item.stage}
                  className={`demo-timeline-seg demo-tone-${item.tone}`}
                  style={{ width: `${(item.seconds / NPSM_TOTAL_SECONDS) * 100}%` }}
                />
              ))}
            </div>
            <ol className="demo-timeline-list">
              {NPSM_TIMELINE.map((item) => (
                <li key={item.stage} className="demo-timeline-item">
                  <span className={`demo-timeline-dot demo-tone-${item.tone}`} aria-hidden="true" />
                  <div className="demo-timeline-copy">
                    <span className="text-mono demo-timeline-name">{item.stage}</span>
                    <span className="demo-timeline-note">{item.note}</span>
                  </div>
                  <div className="demo-timeline-time">
                    <span className="text-mono demo-timeline-duration">{formatDuration(item.seconds)}</span>
                    <span className="demo-timeline-share">
                      {Math.round((item.seconds / NPSM_TOTAL_SECONDS) * 100)}%
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="demo-grid">
          <section className="cf-card demo-card" aria-labelledby="demo-upsolve-heading">
            <div className="demo-card-head">
              <h2 id="demo-upsolve-heading" className="demo-card-title">
                <Clock size={16} aria-hidden="true" />
                Upsolve queue
              </h2>
              <span className="demo-chip">3 active · 1 graduated</span>
            </div>
            <p className="demo-card-sub">
              Spaced reviews at 3d, 7d, and 21d. These entries are samples; no real reviews are scheduled.
            </p>
            <ul className="demo-upsolve-list">
              {UPSOLVE_QUEUE.map((problem) => {
                const graduated = problem.stageIndex >= REVIEW_STAGES.length;
                return (
                  <li key={problem.id} className={`demo-upsolve-item${graduated ? ' is-graduated' : ''}`}>
                    <div className="demo-upsolve-head">
                      <div className="demo-upsolve-info">
                        <div className="demo-upsolve-title">
                          <span className="text-mono demo-problem-id">{problem.id}</span>
                          <span>{problem.title}</span>
                        </div>
                        <div className="demo-upsolve-meta">
                          <span className="text-mono">rating {problem.rating}</span>
                          <span aria-hidden="true">·</span>
                          <span>{problem.note}</span>
                        </div>
                      </div>
                      <div className="demo-upsolve-status">
                        {graduated ? (
                          <span className="badge badge-green">
                            <CheckCircle2 size={12} aria-hidden="true" />
                            Graduated
                          </span>
                        ) : (
                          <span className="badge badge-blue">Stage {REVIEW_STAGES[problem.stageIndex]}</span>
                        )}
                      </div>
                    </div>
                    <div className="demo-stage-row">
                      <ol className="demo-stage-track" aria-label={`Review stages for ${problem.id}`}>
                        {REVIEW_STAGES.map((step, index) => {
                          let state = 'upcoming';
                          if (graduated || index < problem.stageIndex) state = 'done';
                          else if (index === problem.stageIndex) state = 'current';
                          return (
                            <li key={step} className={`demo-stage-step is-${state}`}>
                              {state === 'done' && <CheckCircle2 size={13} aria-hidden="true" />}
                              {state === 'current' && <Clock size={13} aria-hidden="true" />}
                              {state === 'upcoming' && <span className="demo-stage-dot" aria-hidden="true" />}
                              <span className="text-mono">{step}</span>
                            </li>
                          );
                        })}
                      </ol>
                      <span className={`demo-next-review${graduated ? ' is-graduated' : ''}`}>
                        {problem.nextReview}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="cf-card demo-card" aria-labelledby="demo-coach-heading">
            <div className="demo-card-head">
              <h2 id="demo-coach-heading" className="demo-card-title">
                <BrainCircuit size={16} aria-hidden="true" />
                Coach report
              </h2>
              <span className="demo-chip">Sample session {SAMPLE_PROBLEM.id}</span>
            </div>

            <h3 className="demo-coach-headline">{COACH_REPORT.headline}</h3>

            <div className="demo-highlight">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{COACH_REPORT.highlight}</span>
            </div>

            <div>
              <h4 className="demo-subhead">
                <AlertTriangle size={13} aria-hidden="true" />
                Diagnosed mistakes
              </h4>
              <ul className="demo-mistake-list">
                {COACH_REPORT.mistakes.map((mistake) => (
                  <li key={mistake.tag} className="demo-mistake">
                    <div className="demo-mistake-top">
                      <span className="text-mono demo-mistake-tag">{mistake.tag}</span>
                      <span className="demo-mistake-when">{mistake.when}</span>
                    </div>
                    <p className="demo-mistake-issue">{mistake.issue}</p>
                    <p className="demo-mistake-fix">
                      <span>Fix</span>
                      {mistake.fix}
                    </p>
                  </li>
                ))}
              </ul>
            </div>

            <blockquote className="demo-socratic">
              <div className="demo-socratic-label">
                <Target size={13} aria-hidden="true" />
                Socratic question
              </div>
              <p>{COACH_REPORT.socraticQuestion}</p>
            </blockquote>
          </section>
        </div>

        <section className="cf-card demo-card" aria-labelledby="demo-reflect-heading">
          <div className="demo-card-head">
            <h2 id="demo-reflect-heading" className="demo-card-title">
              <Lightbulb size={16} aria-hidden="true" />
              Think - Articulate - Reflect
            </h2>
            <span className="demo-chip">Interactive sample</span>
          </div>
          <p className="demo-card-sub">
            Replay sample problem {SAMPLE_PROBLEM.id} · {SAMPLE_PROBLEM.title} (rating {SAMPLE_PROBLEM.rating}).
            Everything below stays in this browser tab.
          </p>

          <div className="demo-reflect-grid">
            <div className="demo-step">
              <div className="demo-step-label">
                <span className="text-mono demo-step-num">01</span>
                Think
              </div>
              <h3 className="demo-step-title">State your hypothesis or invariant</h3>
              <p className="demo-step-copy">
                Before coding {SAMPLE_PROBLEM.id}, write 1-2 sentences describing the claim your solution depends on.
              </p>
              <form className="demo-form" onSubmit={handleHypothesisSubmit} noValidate>
                <label className="demo-label" htmlFor="demo-hypothesis">
                  Hypothesis or invariant
                </label>
                <textarea
                  id="demo-hypothesis"
                  className="demo-textarea"
                  value={hypothesis}
                  onChange={handleHypothesisChange}
                  rows={4}
                  placeholder="A subarray balances exactly when two signed prefix sums match, so one pass with a hash set is enough."
                  aria-invalid={Boolean(hypothesisError)}
                  aria-describedby={hypothesisError ? 'demo-hypothesis-error' : 'demo-hypothesis-help'}
                />
                <div className="demo-form-foot">
                  <span id="demo-hypothesis-help" className="demo-help">
                    1-2 sentences · 8-400 characters
                  </span>
                  <span className="text-mono demo-counter">{hypothesis.trim().length}/400</span>
                </div>
                {hypothesisError && (
                  <p id="demo-hypothesis-error" className="demo-error" role="alert">
                    <AlertTriangle size={14} aria-hidden="true" />
                    {hypothesisError}
                  </p>
                )}
                <div className="demo-form-actions">
                  <button type="submit" className="btn btn-primary">
                    Check hypothesis
                  </button>
                  {acceptedHypothesis && (
                    <span className="demo-valid">
                      <CheckCircle2 size={14} aria-hidden="true" />
                      Accepted
                    </span>
                  )}
                </div>
              </form>
            </div>

            <div className="demo-step">
              <div className="demo-step-label">
                <span className="text-mono demo-step-num">02</span>
                Articulate
              </div>
              <h3 className="demo-step-title">Sample Socratic nudge</h3>
              <p className="demo-step-copy">
                A valid hypothesis unlocks one sample coach nudge, written only for this demo.
              </p>
              {acceptedHypothesis ? (
                <div className="demo-nudge" role="status" aria-live="polite">
                  <Target size={18} aria-hidden="true" />
                  <div>
                    <div className="demo-nudge-label">Sample Socratic nudge</div>
                    <p className="demo-nudge-text">
                      You wrote: “{acceptedHypothesis}” Before writing code, try to break that claim with the smallest
                      edge case you can find. If it survives, which boundary condition in the statement must your
                      implementation check first?
                    </p>
                  </div>
                </div>
              ) : (
                <div className="demo-locked">
                  <Lock size={17} aria-hidden="true" />
                  <p>Submit a valid 1-2 sentence hypothesis in step 01 to reveal the sample Socratic nudge.</p>
                </div>
              )}
            </div>

            <div className="demo-step">
              <div className="demo-step-label">
                <span className="text-mono demo-step-num">03</span>
                Reflect
              </div>
              <h3 className="demo-step-title">Post-AC reflection</h3>
              <p className="demo-step-copy">
                Pretend {SAMPLE_PROBLEM.id} just got Accepted. Why was your invariant correct, and what would you
                test first next time?
              </p>
              <form className="demo-form" onSubmit={handleReflectionSubmit} noValidate>
                <label className="demo-label" htmlFor="demo-reflection">
                  Reflection
                </label>
                <textarea
                  id="demo-reflection"
                  className="demo-textarea"
                  value={reflection}
                  onChange={handleReflectionChange}
                  rows={4}
                  placeholder="The signed prefix sum cancels odd and even positions, so a repeated value marks a valid subarray. Next time I would test a single-element array first."
                  aria-invalid={Boolean(reflectionError)}
                  aria-describedby={reflectionError ? 'demo-reflection-error' : 'demo-reflection-help'}
                />
                <div className="demo-form-foot">
                  <span id="demo-reflection-help" className="demo-help">
                    1-2 sentences · 8-600 characters
                  </span>
                  <span className="text-mono demo-counter">{reflection.trim().length}/600</span>
                </div>
                {reflectionError && (
                  <p id="demo-reflection-error" className="demo-error" role="alert">
                    <AlertTriangle size={14} aria-hidden="true" />
                    {reflectionError}
                  </p>
                )}
                <div className="demo-form-actions">
                  <button type="submit" className="btn btn-primary">
                    Save reflection
                  </button>
                  {savedReflection && (
                    <span className="demo-valid">
                      <CheckCircle2 size={14} aria-hidden="true" />
                      Saved
                    </span>
                  )}
                </div>
              </form>
              {savedReflection && (
                <div className="demo-saved" role="status" aria-live="polite">
                  <CheckCircle2 size={18} aria-hidden="true" />
                  <div>
                    <div className="demo-saved-title">Saved to sample DNA history (client-side demo)</div>
                    <p className="demo-saved-copy">
                      Kept in this page's local demo state only. No backend or LLM call was made.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        <footer className="demo-footer">
          You are viewing sample data. This screen makes no network requests. See docs/PRIVACY.md for how real data
          is handled.
        </footer>
      </main>
    </div>
  );
}
