(function () {
  'use strict';
  if (globalThis.MyCPCTheme) return;

  const STORAGE_KEY = 'mycpcTheme';
  const PRESETS = {
    default: {
      label: 'Default',
      bg: '#0D1117', panel: '#11161F', card: '#0D1117', hover: '#161B22',
      accent: '#5ECFFF', purple: '#A78BFA', gold: '#FBBF24', green: '#4ADE80', red: '#F87171',
      text: '#E6EDF3', muted: '#94A3B8'
    },
    obsidian: {
      label: 'Obsidian',
      bg: '#0A0D12', panel: '#11161F', card: '#161F2C', hover: '#1B2636',
      accent: '#38BDF8', purple: '#A78BFA', gold: '#FBBF24', green: '#4ADE80', red: '#F87171',
      text: '#E6EDF3', muted: '#94A3B8'
    },
    midnight: {
      label: 'Midnight',
      bg: '#080D1F', panel: '#0F1730', card: '#151F3E', hover: '#1C2A52',
      accent: '#818CF8', purple: '#C084FC', gold: '#FBBF24', green: '#34D399', red: '#FB7185',
      text: '#E2E8F0', muted: '#94A3B8'
    },
    'high-contrast': {
      label: 'High Contrast',
      bg: '#000000', panel: '#0A0A0A', card: '#141414', hover: '#242424',
      accent: '#00E5FF', purple: '#E879F9', gold: '#FDE047', green: '#4ADE80', red: '#FF6B6B',
      text: '#FFFFFF', muted: '#D4D4D4'
    }
  };
  const PRESET_KEYS = Object.keys(PRESETS);
  const HEX_RE = /^#[0-9a-f]{6}$/i;

  function normalize(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const preset = PRESET_KEYS.includes(r.preset) ? r.preset : 'default';
    const accent = typeof r.accent === 'string' && HEX_RE.test(r.accent.trim()) ? r.accent.trim() : '';
    return { preset, accent, focusMode: Boolean(r.focusMode) };
  }

  function hexToRgba(hex, alpha) {
    const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#38BDF8';
    const r = parseInt(clean.slice(1, 3), 16);
    const g = parseInt(clean.slice(3, 5), 16);
    const b = parseInt(clean.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function resolve(raw) {
    const cfg = normalize(raw);
    const base = PRESETS[cfg.preset];
    const accent = cfg.accent || base.accent;
    const strong = cfg.preset === 'high-contrast' ? 0.8 : 0.42;
    const soft = cfg.preset === 'high-contrast' ? 0.55 : 0.24;
    return {
      ...base,
      preset: cfg.preset,
      name: base.label,
      accent,
      border: hexToRgba(accent, soft),
      borderStrong: hexToRgba(accent, strong),
      focusMode: cfg.focusMode,
      customAccent: cfg.accent
    };
  }

  let current = normalize(null);
  const listeners = new Set();
  let styleEl = null;

  function isExtensionPage(doc) {
    return location.protocol === 'chrome-extension:' || Boolean(doc?.documentElement?.hasAttribute('data-mycpc-extension'));
  }

  function isCodeforces() {
    return /(^|\.)codeforces\.com$/i.test(location.hostname || '');
  }

  function ensureStyles(doc) {
    if (!doc?.head && !doc?.documentElement) return;
    if (styleEl && styleEl.isConnected) return;
    styleEl = doc.getElementById('mycpc-theme-style');
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = 'mycpc-theme-style';
      styleEl.textContent = `
        html[data-mycpc-focus="on"] .tag-box,
        html[data-mycpc-focus="on"] .problem-tags,
        html[data-mycpc-focus="on"] .problemset-count,
        html[data-mycpc-focus="on"] #sidebar,
        html[data-mycpc-focus="on"] .roundbox.sidebox,
        html[data-mycpc-focus="on"] .roundbox[style*="float: right"],
        html[data-mycpc-focus="on"] ._UserActivityFrame,
        html[data-mycpc-focus="on"] .contest-problems-solved,
        html[data-mycpc-focus="on"] .solved-count {
          display: none !important;
        }
        html[data-mycpc-focus="on"] #mycpc-intel .mycpc-tag,
        html[data-mycpc-focus="on"] #mycpc-intel .mycpc-intel-foot { opacity: 0.35; }
      `;
      (doc.head || doc.documentElement).appendChild(styleEl);
    }
  }

  function render(doc = document) {
    if (!doc?.documentElement) return;
    const p = resolve(current);
    const root = doc.documentElement;
    const extensionPage = isExtensionPage(doc);
    const vars = {
      '--mycpc-bg': p.bg,
      '--mycpc-panel': p.panel,
      '--mycpc-card': p.card,
      '--mycpc-hover': p.hover,
      '--mycpc-border': p.border,
      '--mycpc-border-strong': p.borderStrong,
      '--mycpc-accent': p.accent,
      '--mycpc-purple': p.purple,
      '--mycpc-gold': p.gold,
      '--mycpc-green': p.green,
      '--mycpc-red': p.red,
      '--mycpc-text': p.text,
      '--mycpc-muted': p.muted
    };
    if (extensionPage) {
      Object.assign(vars, {
        '--bg-panel': p.panel,
        '--bg-deep': p.bg,
        '--bg-card': p.card,
        '--bg-hover': p.hover,
        '--border': p.border,
        '--border-s': p.borderStrong,
        '--blue': p.accent,
        '--accent': p.accent,
        '--purple': p.purple,
        '--gold': p.gold,
        '--green': p.green,
        '--red': p.red,
        '--text': p.text,
        '--muted': p.muted
      });
    }
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
    }
    root.dataset.mycpcPreset = p.preset;
    root.dataset.mycpcAccent = p.accent;
    root.dataset.mycpcFocus = isCodeforces() ? (p.focusMode ? 'on' : 'off') : 'off';
    if (isCodeforces()) ensureStyles(doc);
  }

  function emit() {
    const p = resolve(current);
    for (const fn of listeners) {
      try { fn(p); } catch (_) { /* extension page closed */ }
    }
  }

  function setCurrent(raw, persist) {
    current = normalize(raw);
    render();
    if (persist) persistCurrent();
    emit();
  }

  function persistCurrent() {
    try {
      if (globalThis.chrome?.storage?.sync) {
        globalThis.chrome.storage.sync.set({ [STORAGE_KEY]: current }, () => {
          void globalThis.chrome.runtime?.lastError;
        });
      }
    } catch (_) { /* storage unavailable */ }
  }

  function load() {
    return new Promise((resolvePromise) => {
      try {
        if (!globalThis.chrome?.storage?.sync) {
          render();
          resolvePromise(resolve(current));
          return;
        }
        globalThis.chrome.storage.sync.get([STORAGE_KEY], (data) => {
          void globalThis.chrome.runtime?.lastError;
          const next = normalize(data?.[STORAGE_KEY]);
          const changed = JSON.stringify(next) !== JSON.stringify(current);
          current = next;
          render();
          if (changed) emit();
          resolvePromise(resolve(current));
        });
      } catch (_) {
        render();
        resolvePromise(resolve(current));
      }
    });
  }

  function preview(patch) {
    setCurrent({ ...current, ...(patch || {}) }, false);
    return resolve(current);
  }

  function save(patch) {
    setCurrent({ ...current, ...(patch || {}) }, true);
    return resolve(current);
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function apply(doc) {
    render(doc);
  }

  function palette() {
    return resolve(current);
  }

  function isDark() {
    return true;
  }

  try {
    if (globalThis.chrome?.storage?.onChanged) {
      globalThis.chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync' || !changes[STORAGE_KEY]) return;
        const next = normalize(changes[STORAGE_KEY].newValue);
        if (JSON.stringify(next) === JSON.stringify(current)) return;
        current = next;
        render();
        emit();
      });
    }
  } catch (_) { /* storage unavailable */ }

  globalThis.MyCPCTheme = {
    STORAGE_KEY,
    PRESETS,
    PRESET_KEYS,
    normalize,
    resolve,
    load,
    preview,
    save,
    apply,
    palette,
    isDark,
    focusMode: () => current.focusMode,
    onChange,
    get: () => ({ ...current })
  };

  render();
  load();
})();
