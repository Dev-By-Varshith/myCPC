// content/cses.js — CSES Problem Set parser

(function () {
  'use strict';
  const url = window.location.href;
  if (!/cses\.fi\/problemset\/task\/\d+/.test(url)) return;

  const title = document.querySelector('.title-block h1, h1')?.textContent?.trim() || 'CSES Problem';

  // CSES has alternating pre blocks: input, output, input, output, ...
  const pres = [...document.querySelectorAll('.content pre, pre')];
  const tests = [];
  for (let i = 0; i + 1 < pres.length; i += 2) {
    tests.push({ input: pres[i].textContent.trim() + '\n', output: pres[i+1].textContent.trim() + '\n' });
  }

  // Time limit from the constraints section
  const timeLimit = 1000; // CSES default 1s
  const memoryLimit = 512;

  const payload = {
    name:         title,
    group:        'CSES Problem Set',
    url,
    contestId:    null,
    problemIndex: 'A',
    timeLimit,
    memoryLimit,
    tests,
    interactive:  false,
    judge:        'CSES'
  };

  chrome.storage.local.set({ currentProblem: payload, lastUpdated: Date.now() });
  chrome.runtime.sendMessage({ type: 'PROBLEM_PARSED', payload });
  injectButton(payload);

  function injectButton(payload) {
    if (document.getElementById('mycpc-cses-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'mycpc-cses-btn';
    btn.textContent = '🧬 Send to VS Code';
    btn.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9999;background:#2ea043;color:#fff;border:none;border-radius:6px;padding:8px 16px;cursor:pointer;font-size:13px;font-weight:600;box-shadow:0 4px 12px rgba(0,0,0,0.3);';
    btn.addEventListener('click', async () => {
      const ui = window.MyCPCUI;
      btn.disabled = true;
      btn.textContent = 'Sending...';
      const result = ui ? await ui.sendToVSCode(payload) : { ok: false, error: 'myCPC UI helper unavailable' };
      btn.disabled = false;
      if (result.ok) {
        btn.textContent = '✓ Sent to VS Code!';
        btn.style.background = '#16A34A';
        btn.style.color = '#fff';
        ui?.showToast('Problem sent to VS Code. DNA tracking started.', 'success');
        chrome.runtime.sendMessage({ type: 'SENT_TO_VSCODE', problem: payload.name }, () => { void chrome.runtime.lastError; });
      } else {
        btn.textContent = '✗ Send failed';
        btn.style.background = '#B91C1C';
        btn.style.color = '#fff';
        ui?.showError('Could not reach VS Code on port 10043. Open the extension host (F5) and retry.');
      }
    });
    document.body.appendChild(btn);
  }
})();
