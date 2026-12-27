import { useState } from 'react';
import { CheckCircle2, PenLine, RefreshCw } from 'lucide-react';
import { validateReflection } from './reflection';

const BACKEND = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3002';

export default function ReflectionBox({ sessionId, initialReflection = '', canReflect = true }) {
  const [saved, setSaved] = useState(initialReflection || '');
  const [draft, setDraft] = useState(initialReflection || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  if (!canReflect && !saved) {
    return (
      <div className="cf-card" style={{ padding: 16, marginBottom: 0, background: 'var(--bg-code)' }}>
        <div className="text-micro text-muted" style={{ marginBottom: 6 }}>REFLECT — POST-AC REFLECTION</div>
        <div className="text-sm text-secondary">Post-AC reflection unlocks after an accepted solve.</div>
      </div>
    );
  }

  const draftCheck = validateReflection(draft);

  const save = async (event) => {
    event.preventDefault();
    const check = validateReflection(draft);
    if (!check.ok) {
      setError(check.error);
      setMessage('');
      return;
    }
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`${BACKEND}/api/dna/reflection/${sessionId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reflection: check.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `Could not save reflection (HTTP ${res.status})`);
      setSaved(data.reflection || check.value);
      setDraft(data.reflection || check.value);
      setMessage('Reflection saved to DNA history.');
    } catch (err) {
      setError(err.message || 'Could not save reflection. Check that the backend is running.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="cf-card" style={{ padding: 18, marginBottom: 0, display: 'flex', flexDirection: 'column', gap: 10, borderLeft: '3px solid var(--icpc-green)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="text-micro text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <PenLine size={13} /> REFLECT — POST-AC REFLECTION (1-2 SENTENCES)
        </div>
        {saved && (
          <span className="badge badge-green" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <CheckCircle2 size={12} /> Saved
          </span>
        )}
      </div>
      <label htmlFor={`reflection-${sessionId}`} style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
        What hypothesis or invariant failed, and what will you test or change next time?
      </label>
      <textarea
        id={`reflection-${sessionId}`}
        className="text-mono text-sm"
        value={draft}
        onChange={(event) => { setDraft(event.target.value); setMessage(''); setError(''); }}
        placeholder="I assumed ... was always true. Next time I will check ... before submitting."
        rows={2}
        maxLength={600}
        style={{ width: '100%', background: 'var(--bg-code)', border: `1px solid ${error ? 'var(--icpc-red)' : 'var(--border)'}`, borderRadius: 6, padding: '10px 12px', color: 'var(--text-dark)', resize: 'vertical', lineHeight: 1.55 }}
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div className="text-mono text-micro" style={{ color: error ? 'var(--icpc-red)' : 'var(--text-muted)' }}>
          {error || (draft.trim() && !draftCheck.ok ? draftCheck.error : (message || `${draft.trim().length}/600 characters`))}
        </div>
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !draftCheck.ok} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {saving ? <RefreshCw size={12} className="spin" /> : <PenLine size={12} />}
          {saving ? 'Saving...' : (saved ? 'Update reflection' : 'Save reflection')}
        </button>
      </div>
    </form>
  );
}
