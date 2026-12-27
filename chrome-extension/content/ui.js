(function () {
  'use strict';
  if (window.MyCPCUI) return;

  const DARK = {
    bg: '#0A0D12', panel: '#11161F', card: '#161F2C', border: 'rgba(56,189,248,0.28)',
    text: '#E6EDF3', muted: '#94A3B8', accent: '#38BDF8', purple: '#A78BFA',
    gold: '#FBBF24', green: '#4ADE80', red: '#F87171'
  };
  const LIGHT = {
    bg: '#F8FAFC', panel: '#FFFFFF', card: '#F1F5F9', border: 'rgba(2,132,199,0.28)',
    text: '#0F172A', muted: '#64748B', accent: '#0284C7', purple: '#7C3AED',
    gold: '#B45309', green: '#15803D', red: '#B91C1C'
  };

  function isDark() {
    const customTheme = globalThis.MyCPCTheme;
    if (customTheme?.isDark) return customTheme.isDark();
    const root = document.documentElement;
    const body = document.body;
    if (root?.classList?.contains('dark') || body?.classList?.contains('dark')) return true;
    if (root?.classList?.contains('light') || body?.classList?.contains('light')) return false;
    const attr = root?.getAttribute('data-theme') || body?.getAttribute('data-theme') || '';
    if (/dark/i.test(attr)) return true;
    if (/light/i.test(attr)) return false;
    try {
      const stored = localStorage.getItem('theme') || localStorage.getItem('cf_theme');
      if (/dark/i.test(stored || '')) return true;
      if (/light/i.test(stored || '')) return false;
    } catch {}
    return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function theme() {
    const customTheme = globalThis.MyCPCTheme;
    if (customTheme?.palette) return customTheme.palette();
    return isDark() ? DARK : LIGHT;
  }

  let toastTimer = null;
  function showToast(message, type = 'info', duration = 4000) {
    if (!document.body) return;
    const existing = document.getElementById('mycpc-toast');
    if (existing) existing.remove();
    if (toastTimer) clearTimeout(toastTimer);
    const t = theme();
    const accent = type === 'error' ? t.red : type === 'success' ? t.green : t.accent;
    const el = document.createElement('div');
    el.id = 'mycpc-toast';
    el.setAttribute('role', 'alert');
    el.style.cssText = [
      'position:fixed', 'right:20px', 'bottom:20px', 'z-index:2147483647',
      'max-width:360px', 'padding:11px 14px', `background:${t.panel}`, `color:${t.text}`,
      `border:1px solid ${t.border}`, `border-left:3px solid ${accent}`, 'border-radius:10px',
      'box-shadow:0 10px 30px rgba(0,0,0,0.35)', 'font:600 12px/1.45 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif'
    ].join(';');
    el.textContent = String(message || '');
    document.body.appendChild(el);
    toastTimer = setTimeout(() => { if (el.parentNode) el.remove(); }, duration);
  }

  function showError(message, duration = 5000) {
    showToast(message, 'error', duration);
  }

  function attachThemeWatcher(callback) {
    if (typeof callback !== 'function') return () => {};
    let last = JSON.stringify(theme());
    let themeUnsubscribe = null;
    const emit = () => {
      const next = JSON.stringify(theme());
      if (next !== last) {
        last = next;
        callback(isDark());
      }
    };
    const customTheme = globalThis.MyCPCTheme;
    if (customTheme?.onChange) {
      themeUnsubscribe = customTheme.onChange(() => {
        last = '';
        emit();
      });
    }
    const observer = new MutationObserver(emit);
    if (document.documentElement) {
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    }
    if (document.body) {
      observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    }
    const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (mq && mq.addEventListener) mq.addEventListener('change', emit);
    return () => {
      observer.disconnect();
      if (mq && mq.removeEventListener) mq.removeEventListener('change', emit);
      if (themeUnsubscribe) themeUnsubscribe();
    };
  }

  function sendToVSCode(payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'SEND_TO_VSCODE', payload }, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          if (res && res.success) resolve({ ok: true, status: res.status });
          else resolve({ ok: false, error: res?.error || 'VS Code extension is not responding' });
        });
      } catch (e) {
        resolve({ ok: false, error: e?.message || 'VS Code extension is not running' });
      }
    });
  }

  window.MyCPCUI = { isDark, theme, showToast, showError, sendToVSCode, attachThemeWatcher };
})();
