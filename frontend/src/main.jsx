import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { GoogleOAuthProvider } from '@react-oauth/google'
import './index.css'
import App from './App.jsx'
import DemoMode from './DemoMode.jsx'
import PrivacyNotice from './PrivacyNotice.jsx'
import { GOOGLE_CLIENT_ID } from './googleAuth.js'

const isDemoMode = new URLSearchParams(window.location.search).get('demo') === 'true';

// ── LocalStorage to Cloud Interceptor ──
const originalSetItem = localStorage.setItem;
window.originalSetItem = originalSetItem;
window.currentUserId = null;
const BACKEND = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3002';
const SYNCABLE_UI_KEYS = new Set([
  'cf_theme', 'cf_layout', 'cf_filters', 'cf_ui_prefs',
  'ag_theme', 'ag_layout', 'ag_filters', 'ag_ui_prefs'
]);

localStorage.setItem = function (key, value) {
  originalSetItem.apply(this, arguments);

  if (window.currentUserId && SYNCABLE_UI_KEYS.has(key)) {
    fetch(`${BACKEND}/api/users/${window.currentUserId}/kv`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, value })
    }).catch(e => console.warn('Cloud sync failed:', e));
  }
};

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      {isDemoMode ? <DemoMode /> : <App />}
      <PrivacyNotice />
    </GoogleOAuthProvider>
  </StrictMode>,
)
