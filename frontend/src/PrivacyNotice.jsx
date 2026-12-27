import { useState } from 'react';
import { CheckCircle2, Shield } from 'lucide-react';
import './privacy.css';

const STORAGE_KEY = 'mycpc_privacy_notice_v1';

export default function PrivacyNotice() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const persistDismissed = () => {
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      return false;
    }
    return true;
  };

  const dismiss = () => {
    persistDismissed();
    setOpen(false);
  };

  if (!open) return null;

  const handleBackdropClick = (event) => {
    if (event.target === event.currentTarget) dismiss();
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') dismiss();
  };

  return (
    <div
      className="privacy-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-notice-title"
      aria-describedby="privacy-notice-intro"
      tabIndex={-1}
      onClick={handleBackdropClick}
      onKeyDown={handleKeyDown}
    >
      <div className="privacy-modal">
        <div className="privacy-head">
          <span className="privacy-icon" aria-hidden="true">
            <Shield size={22} />
          </span>
          <div>
            <div className="privacy-eyebrow">Privacy notice</div>
            <h2 id="privacy-notice-title" className="privacy-title">
              Your data stays local by default
            </h2>
          </div>
        </div>

        <p id="privacy-notice-intro" className="privacy-intro">
          myCPC is local-first. Here is what happens to your data before you start:
        </p>

        <ul className="privacy-list">
          <li>
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>
              <strong>Local-first storage.</strong> Session telemetry, DNA fingerprints, post-AC reflections, coach
              reports, and the upsolve queue live in a local SQLite database or local JSON on this machine.
            </span>
          </li>
          <li>
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>
              <strong>No LLM calls unless you opt in.</strong> Online coaching stays off until you configure your own
              provider key (BYOK) or connect a local Ollama model.
            </span>
          </li>
          <li>
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>
              <strong>Demo Mode is sample data.</strong> The <code>?demo=true</code> tour uses fictional entries and
              never reads your real history or contacts the backend.
            </span>
          </li>
        </ul>

        <div className="privacy-foot">
          <p className="privacy-doc">
            See <code>docs/PRIVACY.md</code> for full details.
          </p>
          <button type="button" className="btn btn-primary privacy-cta" onClick={dismiss} autoFocus>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
