(function () {
  'use strict';

  const href = window.location.href;
  const pageInfo = parseUrl(href);
  const pageType = detectPageType(pageInfo);
  if (!pageType) return;

  const startTime = Date.now();
  const sent = new Set();

  function parseUrl(url) {
    let m;
    if ((m = url.match(/codeforces\.com\/blog\/entry\/(\d+)/i))) {
      return { kind: 'editorial', entryId: m[1] };
    }
    if ((m = url.match(/codeforces\.com\/(?:contest|gym)\/(\d+)\/submission\/(\d+)/i))) {
      return { kind: 'submission', contestId: m[1], submissionId: m[2] };
    }
    if ((m = url.match(/codeforces\.com\/contest\/(\d+)\/standings/i))) {
      return { kind: 'standings', contestId: m[1] };
    }
    if ((m = url.match(/codeforces\.com\/(?:contest|gym)\/(\d+)\/problem\/([A-Z0-9]+)/i))) {
      return { kind: 'problem', contestId: m[1], problemIndex: m[2].toUpperCase() };
    }
    if ((m = url.match(/codeforces\.com\/problemset\/problem\/(\d+)\/([A-Z0-9]+)/i))) {
      return { kind: 'problem', contestId: m[1], problemIndex: m[2].toUpperCase() };
    }
    if ((m = url.match(/codeforces\.com\/contest\/(\d+)\/([A-Z][0-9]?)(?:[/?#]|$)/))) {
      return { kind: 'problem', contestId: m[1], problemIndex: m[2].toUpperCase() };
    }
    return { kind: null };
  }

  function detectPageType(info) {
    if (info.kind === 'editorial') return 'editorial';
    if (info.kind === 'submission') return 'submission_view';
    if (info.kind === 'standings') return 'standings_check';
    if (info.kind === 'problem') return 'problem_read';
    return null;
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (data) => resolve(data || {}));
      } catch {
        resolve({});
      }
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set(obj, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  function currentProblemContext(stored) {
    const p = stored.currentProblem;
    const contestId = pageInfo.contestId ?? (p?.contestId ?? null);
    let problemIndex = pageInfo.problemIndex ?? null;
    if (!problemIndex && p && p.contestId !== undefined && String(p.contestId) === String(contestId)) {
      problemIndex = p.problemIndex ?? null;
    }
    return { contestId, problemIndex };
  }

  async function reportEvent(type, extra = {}, dedupeKey = null) {
    if (dedupeKey) {
      if (sent.has(dedupeKey)) return;
      sent.add(dedupeKey);
    }
    const stored = await storageGet(['cfHandle']);
    if (!stored.cfHandle) return;
    const payload = {
      cfHandle: stored.cfHandle,
      eventType: type,
      url: href,
      timeSpentMs: Math.max(0, Date.now() - startTime),
      timestamp: new Date().toISOString(),
      ...extra
    };
    try {
      chrome.runtime.sendMessage({ type: 'PASSIVE_EVENT', payload }, () => { void chrome.runtime.lastError; });
    } catch {}
  }

  async function editorialContext() {
    const stored = await storageGet(['currentProblem']);
    const ctx = currentProblemContext(stored);
    return {
      contestId: ctx.contestId,
      problemIndex: ctx.problemIndex,
      problemId: ctx.contestId && ctx.problemIndex ? `${ctx.contestId}${ctx.problemIndex}` : null,
      entryId: pageInfo.entryId
    };
  }

  if (pageType === 'editorial') {
    setTimeout(async () => {
      const ctx = await editorialContext();
      reportEvent('editorial_open', ctx, 'editorial_open');
    }, 3000);

    let exitSent = false;
    const sendExit = async () => {
      if (exitSent) return;
      const durationMs = Date.now() - startTime;
      if (durationMs < 1000) return;
      exitSent = true;
      const ctx = await editorialContext();
      reportEvent('editorial_exit', { ...ctx, durationMs }, 'editorial_exit');
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') sendExit();
    });
    window.addEventListener('pagehide', sendExit);
  }

  if (pageType === 'submission_view') {
    let started = false;
    const setupPeek = (codeEl) => {
      if (started || !codeEl) return;
      started = true;
      const io = new IntersectionObserver(async (entries) => {
        if (!entries[0].isIntersecting) return;
        io.disconnect();

        const verdictEl = document.querySelector('.verdict-accepted, .verdict-rejected, .verdict, span.verdict');
        const verdictText = verdictEl?.textContent?.trim() || '';
        const accepted = Boolean(
          document.querySelector('.verdict-accepted') ||
          /accepted|ok/i.test(verdictText)
        );
        if (!accepted) return;

        const authorEl = document.querySelector('.contestant a, .user a, a[href^="/profile/"]');
        const author = authorEl?.textContent?.trim() || '';
        const stored = await storageGet(['cfHandle', 'currentProblem']);
        if (stored.cfHandle && author && author.toLowerCase() === stored.cfHandle.toLowerCase()) return;

        let contestId = pageInfo.contestId;
        let problemIndex = null;
        const problemLink = document.querySelector(`a[href*="/contest/${contestId}/problem/"], a[href*="/gym/${contestId}/problem/"], a[href*="/problemset/problem/"]`);
        const linkHref = problemLink?.getAttribute('href') || '';
        const lm = linkHref.match(/\/(?:contest|gym)\/(\d+)\/problem\/([A-Z0-9]+)/i) ||
          linkHref.match(/\/problemset\/problem\/(\d+)\/([A-Z0-9]+)/i);
        if (lm) {
          contestId = contestId || lm[1];
          problemIndex = lm[2].toUpperCase();
        }
        if (!problemIndex && stored.currentProblem && String(stored.currentProblem.contestId) === String(contestId)) {
          problemIndex = stored.currentProblem.problemIndex || null;
        }

        const ctx = {
          contestId,
          problemIndex,
          problemId: contestId && problemIndex ? `${contestId}${problemIndex}` : null,
          author,
          verdict: 'AC',
          submissionId: pageInfo.submissionId
        };

        const delayMs = Math.max(0, 2000 - (Date.now() - startTime));
        setTimeout(() => reportEvent('solution_peek', ctx, 'solution_peek'), delayMs);
      }, { threshold: 0.5 });
      io.observe(codeEl);
      setTimeout(() => io.disconnect(), 30000);
    };

    const existingCode = document.querySelector('#program-source-text, .source-code');
    if (existingCode) {
      setupPeek(existingCode);
    } else {
      const observer = new MutationObserver(() => {
        const codeEl = document.querySelector('#program-source-text, .source-code');
        if (codeEl) {
          observer.disconnect();
          setupPeek(codeEl);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => observer.disconnect(), 20000);
    }
  }

  if (pageType === 'standings_check') {
    (async () => {
      const data = await storageGet(['standingsChecks']);
      const contestId = pageInfo.contestId || '';
      const prev = data.standingsChecks || {};
      if (!prev[contestId]) prev[contestId] = { count: 0, firstAt: new Date().toISOString() };
      prev[contestId].count += 1;
      prev[contestId].lastAt = new Date().toISOString();
      await storageSet({ standingsChecks: prev });
      const count = prev[contestId].count;
      const type = count >= 3 ? 'standings_obsession' : 'standings_check';
      reportEvent(type, { contestId, problemIndex: null, checkCount: count, problemId: null }, `${type}_${contestId}`);
    })();
  }

  if (pageType === 'problem_read') {
    let reported = false;
    const reportReadTime = async () => {
      if (reported) return;
      const readTimeMs = Date.now() - startTime;
      if (readTimeMs < 10000) return;
      reported = true;
      const stored = await storageGet(['currentProblem']);
      const ctx = currentProblemContext(stored);
      const problemId = ctx.contestId && ctx.problemIndex ? `${ctx.contestId}${ctx.problemIndex}` : null;
      reportEvent('problem_read_time', {
        contestId: ctx.contestId,
        problemIndex: ctx.problemIndex,
        problemId,
        readTimeMs
      }, 'problem_read_time');
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') reportReadTime();
    });
    window.addEventListener('pagehide', reportReadTime);
  }
})();
