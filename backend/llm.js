'use strict';

const http = require('http');
const https = require('https');

const DEFAULT_TIMEOUT_MS = 25_000;

function stripPIIString(value, handle = '') {
  let s = String(value ?? '');
  if (handle && handle !== 'unknown') {
    s = s.split(handle).join('[redacted-handle]');
  }
  s = s.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]');
  s = s.replace(/\b(?:nvapi-|AIza|sk-|ghp_|gho_|xox[baprs]-)[A-Za-z0-9_\-]{8,}\b/g, '[redacted-key]');
  s = s.replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[redacted-ip]');
  s = s.replace(/https?:\/\/[^\s"')\]]+/g, '[redacted-url]');
  s = s.replace(/\b(?:\+?\d[\d\s\-()]{8,}\d)\b/g, '[redacted-phone]');
  return s;
}

function sanitizeForLLM(value, handle = '', depth = 0) {
  if (depth > 8) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return stripPIIString(value, handle);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(v => sanitizeForLLM(v, handle, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/password|token|api[_-]?key|secret|jsessionid|csrf/i.test(k)) continue;
      if (k === 'cf_handle' || k === 'cfHandle' || k === 'handle') {
        out[k] = '[redacted-handle]';
        continue;
      }
      out[k] = sanitizeForLLM(v, handle, depth + 1);
    }
    return out;
  }
  return String(value);
}

function stripPII(value, handle = '') {
  if (typeof value === 'string') return stripPIIString(value, handle);
  return sanitizeForLLM(value, handle);
}

function extractJson(text) {
  if (!text) return null;
  let cleaned = String(text).trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try { return JSON.parse(cleaned.slice(first, last + 1)); } catch {}
    }
    return null;
  }
}

function httpJson(urlStr, { method = 'POST', headers = {}, body, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(urlStr); } catch (e) { reject(e); return; }
    const isHttps = url.protocol === 'https:';
    const client = isHttps ? https : http;
    const payload = typeof body === 'string' ? body : JSON.stringify(body ?? {});
    const req = client.request({
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        ...headers
      }
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`LLM HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
          return;
        }
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error('LLM returned invalid JSON payload')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('LLM request timed out')));
    req.write(payload);
    req.end();
  });
}

function getLLMConfig(userProvidedKey) {
  const forced = String(process.env.LLM_PROVIDER || '').trim().toLowerCase();
  const geminiKey = userProvidedKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  const groqKey = process.env.GROQ_API_KEY || '';
  const nvidiaKey = process.env.NVIDIA_API_KEY || process.env.NVIDIA_KEY || process.env.NVAPI_KEY || '';
  const ollamaUrl = process.env.OLLAMA_URL || 'http://localhost:11434';
  const allowOllama = forced === 'ollama' || process.env.OLLAMA_ENABLED === 'true' || process.env.OLLAMA_ENABLED === '1';

  if (forced === 'gemini' && geminiKey) return { provider: 'gemini', apiKey: geminiKey, model: process.env.GEMINI_MODEL || 'gemini-1.5-flash' };
  if (forced === 'groq' && groqKey) return { provider: 'groq', apiKey: groqKey, model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile' };
  if (forced === 'nvidia' && nvidiaKey) return { provider: 'nvidia', apiKey: nvidiaKey, model: process.env.NVIDIA_MODEL || 'meta/llama-3.1-70b-instruct' };
  if (forced === 'ollama') return { provider: 'ollama', apiKey: '', model: process.env.OLLAMA_MODEL || 'llama3.2', baseUrl: ollamaUrl };

  if (userProvidedKey) return { provider: 'gemini', apiKey: userProvidedKey, model: process.env.GEMINI_MODEL || 'gemini-1.5-flash' };
  if (geminiKey) return { provider: 'gemini', apiKey: geminiKey, model: process.env.GEMINI_MODEL || 'gemini-1.5-flash' };
  if (groqKey) return { provider: 'groq', apiKey: groqKey, model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile' };
  if (nvidiaKey) return { provider: 'nvidia', apiKey: nvidiaKey, model: process.env.NVIDIA_MODEL || 'meta/llama-3.1-70b-instruct' };
  if (allowOllama) return { provider: 'ollama', apiKey: '', model: process.env.OLLAMA_MODEL || 'llama3.2', baseUrl: ollamaUrl };
  return null;
}

async function callLLM(prompt, config, { json = true, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (!config || !config.provider) throw new Error('No LLM provider configured');
  const provider = config.provider;

  if (provider === 'gemini') {
    const model = config.model || 'gemini-1.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
    const response = await httpJson(url, {
      body: {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 1400,
          ...(json ? { responseMimeType: 'application/json' } : {})
        }
      },
      timeoutMs
    });
    const text = response?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    if (!text) throw new Error('Gemini returned empty response');
    return { text, tokensUsed: response?.usageMetadata?.totalTokenCount || 0, provider, model };
  }

  if (provider === 'groq' || provider === 'nvidia') {
    const endpoint = provider === 'groq'
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : 'https://integrate.api.nvidia.com/v1/chat/completions';
    const model = config.model || (provider === 'groq' ? 'llama-3.3-70b-versatile' : 'meta/llama-3.1-70b-instruct');
    const response = await httpJson(endpoint, {
      headers: { Authorization: `Bearer ${config.apiKey}` },
      body: {
        model,
        temperature: 0.25,
        max_tokens: 1400,
        messages: [{ role: 'user', content: prompt }],
        ...(provider === 'groq' && json ? { response_format: { type: 'json_object' } } : {})
      },
      timeoutMs
    });
    const text = response?.choices?.[0]?.message?.content || '';
    if (!text) throw new Error(`${provider} returned empty response`);
    return { text, tokensUsed: response?.usage?.total_tokens || 0, provider, model };
  }

  if (provider === 'ollama') {
    const base = String(config.baseUrl || 'http://localhost:11434').replace(/\/+$/, '');
    const endpoint = base.endsWith('/api/chat') ? base : `${base}/api/chat`;
    const model = config.model || 'llama3.2';
    const response = await httpJson(endpoint, {
      body: {
        model,
        stream: false,
        messages: [{ role: 'user', content: prompt }],
        ...(json ? { format: 'json' } : {})
      },
      timeoutMs
    });
    const text = response?.message?.content || response?.response || '';
    if (!text) throw new Error('Ollama returned empty response');
    return { text, tokensUsed: response?.eval_count || 0, provider, model };
  }

  throw new Error(`Unsupported LLM provider: ${provider}`);
}

function buildDeterministicPlanner(fingerprint) {
  const f = fingerprint || {};
  const bottleneck = f.bottleneck_diagnosis || 'No blocking bottleneck detected.';
  let question = 'What invariant must remain true after each step of your approach, and where does it first break?';
  if ((f.red_score || 0) >= 0.5) question = 'You saw the same failure class more than once. What single assumption about the failing case have you not tested yet?';
  else if ((f.thrash_index || 0) >= 0.5) question = 'Before rewriting again, which concrete observation proves the current implementation is wrong?';
  else if ((f.planning_ratio || 0) < 0.05) question = 'What constraint or invariant did you skip defining before writing the first line?';
  else if ((f.tilt_score || 0) >= 0.5) question = 'What evidence would justify the next submission instead of another rapid attempt?';
  else if ((f.npsm_state || '') === 'STUCK') question = 'What is the smallest example where your current idea produces the wrong answer or stalls?';

  let drill = 'Write the invariant and complexity bound in one sentence before editing; then test the smallest counterexample.';
  if ((f.red_score || 0) >= 0.5) drill = 'Take the last failing case, write the expected output by hand, then patch only the branch responsible.';
  else if ((f.thrash_index || 0) >= 0.5) drill = 'Pause edits for two minutes; list two competing approaches and pick one based on constraints.';
  else if ((f.planning_ratio || 0) < 0.05) drill = 'Spend five minutes on paper deriving the invariant and edge cases before touching the editor.';
  else if ((f.tilt_score || 0) >= 0.5) drill = 'Run one targeted local test per hypothesis and forbid a new submission until it passes.';

  return {
    root_cause: bottleneck,
    socratic_question: question,
    micro_drill: drill
  };
}

async function runTwoStageSocratic({ fingerprint, metrics, handle, userProvidedKey, config: providedConfig }) {
  const config = providedConfig || getLLMConfig(userProvidedKey);
  if (!config) return null;

  const safeFingerprint = sanitizeForLLM(fingerprint || {}, handle);
  const safeMetrics = sanitizeForLLM(metrics || {}, handle);
  const fallbackPlanner = buildDeterministicPlanner(fingerprint || {});

  const plannerPrompt = `You are a hidden planning module for a competitive programming coach.
Return ONLY strict JSON with exactly these keys:
{"root_cause": "one concise sentence", "socratic_question": "one question that nudges without revealing the solution", "micro_drill": "one concrete 5-15 minute exercise"}
Never include source code, full algorithms, or a complete solution.
Base your output only on the sanitized telemetry below.

FINGERPRINT:
${JSON.stringify(safeFingerprint)}

SESSION METRICS:
${JSON.stringify(safeMetrics)}`;

  let planner = fallbackPlanner;
  let tokensUsed = 0;
  try {
    const plannerCall = await callLLM(plannerPrompt, config, { json: true });
    tokensUsed += plannerCall.tokensUsed || 0;
    const parsed = extractJson(plannerCall.text);
    if (parsed && typeof parsed.root_cause === 'string' && typeof parsed.socratic_question === 'string' && typeof parsed.micro_drill === 'string') {
      planner = {
        root_cause: parsed.root_cause,
        socratic_question: parsed.socratic_question,
        micro_drill: parsed.micro_drill
      };
    }
  } catch (e) {
    console.warn('[LLM] Planner stage failed; using deterministic planner:', e.message);
  }

  const safePlanner = sanitizeForLLM(planner, handle);
  const coachPrompt = `You are a Socratic competitive-programming coach.
Never provide complete source code, a complete accepted solution, or step-by-step full implementation.
Ask one focused question and assign one small drill derived from the hidden planner.
Return ONLY valid JSON with exactly these keys:
{
  "styleSummary": "2 sentences max",
  "strugglePoints": [{"timestamp": "relative time", "issue": "short label", "explanation": "one sentence"}],
  "pivotAnalysis": "1-2 sentences",
  "growthPlan": [{"title": "short action", "detail": "one concrete sentence"}],
  "merit": "one sentence",
  "demerit": "one sentence",
  "root_cause": "from planner",
  "socratic_question": "from planner",
  "micro_drill": "from planner"
}

HIDDEN PLANNER:
${JSON.stringify(safePlanner)}

SANITIZED SESSION METRICS:
${JSON.stringify(safeMetrics)}`;

  try {
    const coachCall = await callLLM(coachPrompt, config, { json: true });
    tokensUsed += coachCall.tokensUsed || 0;
    const parsed = extractJson(coachCall.text);
    if (parsed && typeof parsed === 'object') {
      const report = {
        styleSummary: typeof parsed.styleSummary === 'string' ? parsed.styleSummary : 'Session analyzed from deterministic telemetry.',
        strugglePoints: Array.isArray(parsed.strugglePoints) ? parsed.strugglePoints : [],
        pivotAnalysis: typeof parsed.pivotAnalysis === 'string' ? parsed.pivotAnalysis : '',
        growthPlan: Array.isArray(parsed.growthPlan) ? parsed.growthPlan : [],
        merit: typeof parsed.merit === 'string' ? parsed.merit : '',
        demerit: typeof parsed.demerit === 'string' ? parsed.demerit : '',
        root_cause: typeof parsed.root_cause === 'string' ? parsed.root_cause : planner.root_cause,
        socratic_question: typeof parsed.socratic_question === 'string' ? parsed.socratic_question : planner.socratic_question,
        micro_drill: typeof parsed.micro_drill === 'string' ? parsed.micro_drill : planner.micro_drill
      };
      return {
        deterministic: false,
        provider: config.provider,
        model: config.model,
        planner,
        report,
        tokensUsed
      };
    }
  } catch (e) {
    console.warn('[LLM] Coach stage failed; using deterministic report:', e.message);
  }

  return {
    deterministic: false,
    provider: config.provider,
    model: config.model,
    planner,
    report: null,
    tokensUsed,
    failed: true
  };
}

module.exports = {
  stripPII,
  stripPIIString,
  sanitizeForLLM,
  extractJson,
  getLLMConfig,
  callLLM,
  buildDeterministicPlanner,
  runTwoStageSocratic
};
