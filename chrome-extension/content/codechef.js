// content/codechef.js — CodeChef parser

(function () {
  'use strict';
  const url = window.location.href;

  const title = document.querySelector('h1.problem-name, h1')?.textContent?.trim() || 'CodeChef Problem';

  // Time limit
  const tlEl = document.querySelector('.problem-constraints li, [data-label="Time Limit"]');
  const timeLimit = parseInt(tlEl?.textContent?.match(/\d+/)?.[0] || '2') * 1000;
  const memoryLimit = 256;

  // Sample tests from pre blocks
  const pres = [...document.querySelectorAll('.problem-statement pre, .sample-problem pre')];
  const tests = [];
  for (let i = 0; i + 1 < pres.length; i += 2) {
    tests.push({ input: pres[i].textContent.trim() + '\n', output: pres[i+1].textContent.trim() + '\n' });
  }

  const payload = { name: title, group: 'CodeChef', url, contestId: null, problemIndex: 'A', timeLimit, memoryLimit, tests, interactive: false, judge: 'CodeChef' };

  chrome.storage.local.set({ currentProblem: payload, lastUpdated: Date.now() });
  chrome.runtime.sendMessage({ type: 'PROBLEM_PARSED', payload });
  injectButton(payload);

  function injectButton(payload) {
    if (document.getElementById('mycpc-cc-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'mycpc-cc-btn';
    btn.textContent = '🧬 Send to VS Code';
    btn.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9999;background:#2ea043;color:#fff;border:none;border-radius:6px;padding:8px 16px;cursor:pointer;font-size:13px;font-weight:600;';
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
