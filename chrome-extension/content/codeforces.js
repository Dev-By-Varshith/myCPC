(function () {
  'use strict';

  const url = window.location.href;
  const isProblem = /codeforces\.com\/(contest|problemset\/problem|gym)\/(\d+)\/(problem\/)?([A-Z0-9]+)/i.test(url);
  const isContest = /codeforces\.com\/contest\/(\d+)/.test(url) && !isProblem;

  if (isProblem) parseProblem();
  if (isContest || isProblem) injectContestSidekick();

  function parseProblem() {
    const problemDiv = document.querySelector('.problem-statement');
    if (!problemDiv) return;

    const title = document.querySelector('.title')?.textContent?.trim() || 'Unknown';
    const timeLimitEl = document.querySelector('.time-limit');
    const memoryLimitEl = document.querySelector('.memory-limit');

    const timeLimitText = timeLimitEl?.textContent?.replace(/[^0-9.]/g, '') || '2';
    const memLimitText = memoryLimitEl?.textContent?.replace(/[^0-9]/g, '') || '256';
    const timeLimit = Math.round(parseFloat(timeLimitText) * 1000);
    const memoryLimit = parseInt(memLimitText, 10);

    const urlMatch = url.match(/contest\/(\d+)\/(?:problem\/)?([A-Z0-9]+)/i)
      || url.match(/problemset\/problem\/(\d+)\/([A-Z0-9]+)/i)
      || url.match(/gym\/(\d+)\/(?:problem\/)?([A-Z0-9]+)/i);
    const contestId = urlMatch ? parseInt(urlMatch[1], 10) : null;
    const problemIndex = urlMatch ? urlMatch[2].toUpperCase() : 'A';

    const contestTitle = document.querySelector('.contest-name a, #header .rtable td a')?.textContent?.trim()
      || document.title.replace(' - Codeforces', '').trim();

    const tests = [];
    const inputDivs = document.querySelectorAll('.sample-test .input pre');
    const outputDivs = document.querySelectorAll('.sample-test .output pre');
    for (let i = 0; i < inputDivs.length; i++) {
      tests.push({
        input: cleanPre(inputDivs[i]),
        output: cleanPre(outputDivs[i] || document.createElement('pre'))
      });
    }

    const isInteractive = /interact/i.test(problemDiv.textContent || '');
    const payload = {
      name: `${problemIndex}. ${title}`,
      group: contestTitle,
      url,
      contestId,
      problemIndex,
      timeLimit,
      memoryLimit,
      tests,
      interactive: isInteractive,
      judge: 'Codeforces',
      languages: []
    };

    chrome.storage.local.set({ currentProblem: payload, lastUpdated: Date.now() });
    chrome.runtime.sendMessage({ type: 'PROBLEM_PARSED', payload }, () => { void chrome.runtime.lastError; });
    injectProblemIntelligence(payload);
  }

  function ensureIntelStyles() {
    if (document.getElementById('mycpc-intel-styles')) return;
    const style = document.createElement('style');
    style.id = 'mycpc-intel-styles';
    style.textContent = `
      #mycpc-intel {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 12px;
        border-radius: 10px;
        padding: 12px 14px;
        margin: 12px 0;
        border: 1px solid var(--mycpc-border);
        background: var(--mycpc-panel);
        color: var(--mycpc-text);
        box-shadow: 0 4px 18px rgba(0,0,0,0.14);
      }
      #mycpc-intel.mycpc-dark {
        --mycpc-panel: linear-gradient(135deg, #11161F 0%, #161F2C 100%);
        --mycpc-border: rgba(56,189,248,0.28);
        --mycpc-card: rgba(255,255,255,0.04);
        --mycpc-text: #E6EDF3;
        --mycpc-muted: #94A3B8;
        --mycpc-accent: #38BDF8;
        --mycpc-purple: #A78BFA;
        --mycpc-gold: #FBBF24;
        --mycpc-green: #4ADE80;
        --mycpc-red: #F87171;
      }
      #mycpc-intel.mycpc-light {
        --mycpc-panel: linear-gradient(135deg, #FFFFFF 0%, #F1F5F9 100%);
        --mycpc-border: rgba(2,132,199,0.25);
        --mycpc-card: rgba(15,23,42,0.04);
        --mycpc-text: #0F172A;
        --mycpc-muted: #64748B;
        --mycpc-accent: #0284C7;
        --mycpc-purple: #7C3AED;
        --mycpc-gold: #B45309;
        --mycpc-green: #15803D;
        --mycpc-red: #B91C1C;
      }
      #mycpc-intel .mycpc-intel-head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
      #mycpc-intel .mycpc-intel-title { font-weight: 700; color: var(--mycpc-accent); font-size: 12px; }
      #mycpc-intel .mycpc-intel-loading { color: var(--mycpc-muted); font-size: 10px; margin-left: auto; }
      #mycpc-intel .mycpc-intel-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
      #mycpc-intel .mycpc-metric {
        background: var(--mycpc-card); border: 1px solid var(--mycpc-border);
        border-radius: 6px; padding: 8px 6px; text-align: center;
      }
      #mycpc-intel .mycpc-metric-val { font-size: 16px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      #mycpc-intel .mycpc-metric-lbl { font-size: 9px; color: var(--mycpc-muted); margin-top: 2px; text-transform: uppercase; letter-spacing: 0.4px; }
      #mycpc-intel .val-cf { color: var(--mycpc-gold); }
      #mycpc-intel .val-you { color: var(--mycpc-purple); }
      #mycpc-intel .val-time { color: var(--mycpc-accent); }
      #mycpc-intel .mycpc-intel-foot { margin-top: 10px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 24px; font-size: 10px; color: var(--mycpc-muted); }
      #mycpc-intel .mycpc-tag {
        background: rgba(124,58,237,0.12); border: 1px solid rgba(124,58,237,0.28);
        color: var(--mycpc-purple); border-radius: 10px; padding: 1px 7px; font-family: ui-monospace, monospace;
      }
      #mycpc-intel .mycpc-note { color: var(--mycpc-muted); font-style: italic; }
      #mycpc-intel .mycpc-send-btn {
        margin-left: auto; background: #15803D; color: #FFFFFF; border: none; border-radius: 5px;
        padding: 4px 11px; cursor: pointer; font-size: 11px; font-weight: 600;
      }
      #mycpc-intel .mycpc-send-btn:hover { background: #166534; }
      #mycpc-intel .mycpc-send-btn:disabled { opacity: 0.7; cursor: wait; }
      #mycpc-intel .mycpc-intel-error {
        grid-column: 1 / -1; display: flex; align-items: center; gap: 10px;
        color: var(--mycpc-red); font-size: 11px; line-height: 1.5;
      }
      #mycpc-intel .mycpc-retry {
        margin-left: auto; background: transparent; color: var(--mycpc-accent);
        border: 1px solid var(--mycpc-border); border-radius: 5px; padding: 3px 10px;
        cursor: pointer; font-size: 11px; font-weight: 600;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function applyIntelTheme(el) {
    const dark = window.MyCPCUI ? window.MyCPCUI.isDark() : true;
    el.classList.toggle('mycpc-dark', dark);
    el.classList.toggle('mycpc-light', !dark);
    const t = window.MyCPCUI?.theme?.();
    if (t) {
      const vars = {
        '--mycpc-panel': t.panel, '--mycpc-card': t.card, '--mycpc-border': t.border,
        '--mycpc-text': t.text, '--mycpc-muted': t.muted, '--mycpc-accent': t.accent,
        '--mycpc-purple': t.purple, '--mycpc-gold': t.gold, '--mycpc-green': t.green,
        '--mycpc-red': t.red
      };
      for (const [key, value] of Object.entries(vars)) el.style.setProperty(key, value);
    }
  }

  function injectProblemIntelligence(payload) {
    if (document.getElementById('mycpc-intel')) return;
    const stmt = document.querySelector('.problem-statement');
    if (!stmt) return;

    ensureIntelStyles();
    const el = document.createElement('div');
    el.id = 'mycpc-intel';
    applyIntelTheme(el);
    el.innerHTML = `
      <div class="mycpc-intel-head">
        <span style="font-size:15px;">🧬</span>
        <span class="mycpc-intel-title">myCPC Intelligence</span>
        <span id="mycpc-loading" class="mycpc-intel-loading">Loading your profile...</span>
      </div>
      <div id="mycpc-intel-body" class="mycpc-intel-grid"></div>
      <div id="mycpc-intel-foot" class="mycpc-intel-foot"></div>
    `;
    stmt.parentNode.insertBefore(el, stmt);

    if (window.MyCPCUI && window.MyCPCUI.attachThemeWatcher) {
      window.MyCPCUI.attachThemeWatcher(() => {
        if (document.getElementById('mycpc-intel')) applyIntelTheme(el);
      });
    }

    const load = async () => {
      const loading = document.getElementById('mycpc-loading');
      const body = document.getElementById('mycpc-intel-body');
      const foot = document.getElementById('mycpc-intel-foot');
      if (!body || !foot) return;
      body.style.gridTemplateColumns = 'repeat(3, 1fr)';
      if (loading) {
        loading.style.display = 'inline';
        loading.textContent = 'Loading your profile...';
      }
      foot.innerHTML = '';
      const result = await fetchIntelligence(payload);
      if (loading) loading.style.display = 'none';
      if (!result.ok) {
        renderIntelError(result, load);
        return;
      }
      renderIntelligence(result.data, payload);
    };

    load();
  }

  async function fetchIntelligence(payload) {
    try {
      const stored = await chrome.storage.local.get(['cfHandle', 'backendUrl']);
      const handle = String(stored.cfHandle || '').trim();
      if (!handle) return { ok: false, reason: 'no_handle' };
      const backend = (stored.backendUrl || globalThis.APP_CONFIG.backendUrl || 'http://localhost:3002').replace(/\/+$/, '');
      const params = new URLSearchParams({
        cfHandle: handle,
        contestId: payload.contestId ?? '',
        problemIndex: payload.problemIndex ?? '',
        timeLimit: payload.timeLimit ?? '',
        judge: payload.judge || 'Codeforces'
      });
      const res = await fetch(`${backend}/api/dna/problem-intel?${params.toString()}`, {
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined
      });
      if (!res.ok) return { ok: false, reason: 'http', message: `Backend returned HTTP ${res.status}` };
      const data = await res.json();
      if (!data || data.success === false || data.error) {
        return { ok: false, reason: 'backend', message: data?.error || 'Backend could not compute intelligence' };
      }
      return { ok: true, data };
    } catch (e) {
      const timedOut = e?.name === 'TimeoutError' || /abort/i.test(e?.message || '');
      return {
        ok: false,
        reason: 'unreachable',
        message: timedOut ? 'myCPC backend timed out.' : 'myCPC backend is offline (expected at http://localhost:3002).'
      };
    }
  }

  function renderIntelError(result, retry) {
    const body = document.getElementById('mycpc-intel-body');
    const foot = document.getElementById('mycpc-intel-foot');
    if (!body || !foot) return;
    const messages = {
      no_handle: 'Set your Codeforces handle in the myCPC popup to unlock personal intelligence.',
      http: result.message || 'Backend error.',
      backend: result.message || 'Backend error.',
      unreachable: result.message || 'myCPC backend is offline (expected at http://localhost:3002).'
    };
    const message = messages[result.reason] || result.message || 'Could not load intelligence.';
    body.style.gridTemplateColumns = '1fr';
    body.innerHTML = `
      <div class="mycpc-intel-error">
        <span>${escapeHtml(message)}</span>
        <button id="mycpc-intel-retry" class="mycpc-retry" type="button">Retry</button>
      </div>
    `;
    const btn = document.getElementById('mycpc-intel-retry');
    if (btn) btn.addEventListener('click', () => retry());
    if (result.reason === 'unreachable') {
      foot.innerHTML = '<span class="mycpc-note">Start the backend with npm run dev, then retry.</span>';
    }
  }

  function renderIntelligence(intel, payload) {
    const body = document.getElementById('mycpc-intel-body');
    const foot = document.getElementById('mycpc-intel-foot');
    if (!body) return;

    const cfDiff = intel?.cfDifficulty ?? '—';
    const yourDiff = intel?.yourDifficulty ?? '—';
    const predictedMin = intel?.predictedMinutes;
    const predicted = predictedMin !== null && predictedMin !== undefined ? `~${predictedMin}m` : '—';
    const tags = Array.isArray(intel?.topTags) ? intel.topTags : [];

    body.style.gridTemplateColumns = 'repeat(3, 1fr)';
    body.innerHTML = `
      <div class="mycpc-metric">
        <div class="mycpc-metric-val val-cf">${escapeHtml(String(cfDiff))}</div>
        <div class="mycpc-metric-lbl">CF Rating</div>
      </div>
      <div class="mycpc-metric">
        <div class="mycpc-metric-val val-you">${escapeHtml(String(yourDiff))}</div>
        <div class="mycpc-metric-lbl">For You</div>
      </div>
      <div class="mycpc-metric">
        <div class="mycpc-metric-val val-time">${escapeHtml(predicted)}</div>
        <div class="mycpc-metric-lbl">Your Predicted Time</div>
      </div>
    `;

    const tagHtml = tags.map(t => `<span class="mycpc-tag">${escapeHtml(String(t))}</span>`).join('');
    const estimateNote = predictedMin === null || predictedMin === undefined
      ? '<span class="mycpc-note">No personal time estimate yet — complete a tracked session.</span>'
      : '';
    if (foot) {
      foot.innerHTML = `
        ${tagHtml}
        ${estimateNote}
        <button id="mycpc-send-btn" class="mycpc-send-btn" type="button">▶ Send to VS Code</button>
      `;
      const sendBtn = document.getElementById('mycpc-send-btn');
      if (sendBtn) sendBtn.addEventListener('click', () => sendToVSCode(payload, sendBtn));
    }
  }

  async function sendToVSCode(payload, btn) {
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Sending...';
    }
    const ui = window.MyCPCUI;
    const result = ui
      ? await ui.sendToVSCode(payload)
      : { ok: false, error: 'myCPC UI helper unavailable' };
    if (result.ok) {
      if (btn) {
        btn.textContent = '✓ Sent!';
        btn.style.background = '#16A34A';
        btn.disabled = false;
      }
      ui?.showToast('Problem sent to VS Code. DNA tracking started.', 'success');
      chrome.runtime.sendMessage({ type: 'SENT_TO_VSCODE', problem: payload.name }, () => { void chrome.runtime.lastError; });
    } else {
      if (btn) {
        btn.textContent = '▶ Send to VS Code';
        btn.disabled = false;
      }
      ui?.showError('Could not reach VS Code on port 10043. Open the extension host (F5) and retry.');
    }
  }

  function injectContestSidekick() {
    const contestMatch = url.match(/contest\/(\d+)/);
    if (!contestMatch) return;
    const contestId = contestMatch[1];
    chrome.runtime.sendMessage({ type: 'CHECK_CONTEST', contestId }, (data) => {
      if (chrome.runtime.lastError) return;
      if (data?.isLive) renderSidekick(data);
    });
  }

  function renderSidekick(data) {
    if (document.getElementById('mycpc-sidekick')) return;
    const ui = window.MyCPCUI;
    const t = ui ? ui.theme() : { panel: '#11161F', border: 'rgba(56,189,248,0.3)', text: '#E6EDF3', muted: '#94A3B8', accent: '#38BDF8', green: '#4ADE80', gold: '#FBBF24', red: '#F87171' };

    const widget = document.createElement('div');
    widget.id = 'mycpc-sidekick';
    widget.style.cssText = `
      position: fixed; bottom: 20px; right: 20px; z-index: 99999;
      width: 230px; background: ${t.panel}; border: 1px solid ${t.border};
      border-radius: 10px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 12px; color: ${t.text}; box-shadow: 0 8px 32px rgba(0,0,0,0.4); overflow: hidden;
    `;
    widget.innerHTML = `
      <div id="mycpc-sk-header" style="padding:8px 12px;display:flex;align-items:center;gap:6px;cursor:pointer;border-bottom:1px solid ${t.border};">
        <span>🏆</span>
        <span id="mycpc-sk-title" style="font-weight:700;color:${t.accent};font-size:11px;">myCPC Contest Coach</span>
        <span id="mycpc-sk-toggle" style="margin-left:auto;color:${t.muted};">▼</span>
      </div>
      <div id="mycpc-sk-body" style="padding:10px 12px;">
        <div id="mycpc-timer" style="text-align:center;font-size:22px;font-family:monospace;color:${t.green};font-weight:700;margin-bottom:8px;">${data.timeRemaining || '--:--:--'}</div>
        <div id="mycpc-problems" style="display:flex;flex-direction:column;gap:4px;"></div>
      </div>
    `;
    document.body.appendChild(widget);

    const applySidekickTheme = (palette) => {
      const pt = palette || (ui ? ui.theme() : t);
      widget.style.background = pt.panel;
      widget.style.borderColor = pt.border;
      widget.style.color = pt.text;
      widget.style.setProperty('--mycpc-accent', pt.accent);
      widget.style.setProperty('--mycpc-gold', pt.gold);
      widget.style.setProperty('--mycpc-green', pt.green);
      widget.style.setProperty('--mycpc-red', pt.red);
      const title = document.getElementById('mycpc-sk-title');
      if (title) title.style.color = pt.accent;
      const timer = document.getElementById('mycpc-timer');
      if (timer) timer.style.color = 'var(--mycpc-green)';
    };
    applySidekickTheme(t);
    if (ui?.attachThemeWatcher) {
      ui.attachThemeWatcher(() => applySidekickTheme(ui.theme()));
    }

    document.getElementById('mycpc-sk-header')?.addEventListener('click', () => {
      const body = document.getElementById('mycpc-sk-body');
      const toggle = document.getElementById('mycpc-sk-toggle');
      if (!body) return;
      const hidden = body.style.display === 'none';
      body.style.display = hidden ? 'block' : 'none';
      if (toggle) toggle.textContent = hidden ? '▼' : '▶';
    });

    if (data.endTime) startTimer(data.endTime);
    if (data.problems) renderProblems(data.problems);
  }

  function startTimer(endTimeMs) {
    function tick() {
      const remaining = endTimeMs - Date.now();
      const el = document.getElementById('mycpc-timer');
      if (!el) return;
      if (remaining <= 0) {
        el.textContent = '00:00:00';
        return;
      }
      const h = Math.floor(remaining / 3600000);
      const m = Math.floor((remaining % 3600000) / 60000);
      const s = Math.floor((remaining % 60000) / 1000);
      el.textContent = `${pad(h)}:${pad(m)}:${pad(s)}`;
      el.style.color = remaining < 900000 ? 'var(--mycpc-red)' : remaining < 1800000 ? 'var(--mycpc-gold)' : 'var(--mycpc-green)';
    }
    tick();
    setInterval(tick, 1000);
  }

  function renderProblems(problems) {
    const container = document.getElementById('mycpc-problems');
    if (!container) return;
    container.innerHTML = problems.map(p => {
      const icon = p.solved ? '✅' : p.attempted ? '🔴' : '⬜';
      const time = p.solvedAt ? formatTime(p.solvedAt) : p.attempted ? `${p.timeSpent}m` : '';
      return `<div style="display:flex;align-items:center;gap:6px;font-size:11px;">
        <span>${icon}</span>
        <span style="font-weight:700;color:var(--mycpc-accent);">${escapeHtml(p.index || '')}</span>
        <span style="flex:1;color:inherit;opacity:.8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.name || '')}</span>
        <span style="opacity:.6;font-size:10px;font-family:monospace;">${escapeHtml(time)}</span>
      </div>`;
    }).join('');
  }

  function cleanPre(el) {
    return (el.innerText || el.textContent || '').trim() + '\n';
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function formatTime(ms) {
    const m = Math.floor(ms / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    return `${pad(m)}:${pad(s)}`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
})();
