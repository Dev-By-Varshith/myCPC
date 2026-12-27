'use strict';

const CODE_FORCES_API = 'https://codeforces.com/api/';

class TokenBucket {
  constructor({ capacity = 4, refillPerSec = 4 } = {}) {
    this.capacity = capacity;
    this.tokens = capacity;
    this.refillPerSec = refillPerSec;
    this.lastRefill = Date.now();
    this.queue = Promise.resolve();
  }

  take() {
    this.queue = this.queue.then(async () => {
      while (true) {
        const now = Date.now();
        const elapsed = (now - this.lastRefill) / 1000;
        this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSec);
        this.lastRefill = now;
        if (this.tokens >= 1) {
          this.tokens -= 1;
          return;
        }
        const waitMs = Math.ceil(((1 - this.tokens) / this.refillPerSec) * 1000);
        await new Promise(resolve => setTimeout(resolve, waitMs));
      }
    });
    return this.queue;
  }
}

function createCfClient({ cacheDb = null, cacheTtlMs = 5 * 60 * 1000, fetchImpl = globalThis.fetch } = {}) {
  if (!fetchImpl) throw new Error('fetch is not available in this Node runtime');
  const bucket = new TokenBucket({ capacity: 4, refillPerSec: 4 });

  if (cacheDb) {
    cacheDb.prepare(`
      CREATE TABLE IF NOT EXISTS cf_api_cache (
        endpoint TEXT PRIMARY KEY,
        response TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
      )
    `).run();
  }

  async function readCache(endpoint) {
    if (!cacheDb) return null;
    const row = cacheDb.prepare('SELECT response, fetched_at FROM cf_api_cache WHERE endpoint = ?').get(endpoint);
    if (!row) return null;
    if (Date.now() - row.fetched_at > cacheTtlMs) return null;
    try {
      return JSON.parse(row.response);
    } catch {
      return null;
    }
  }

  function writeCache(endpoint, result) {
    if (!cacheDb) return;
    cacheDb.prepare(`
      INSERT INTO cf_api_cache (endpoint, response, fetched_at)
      VALUES (?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET response = excluded.response, fetched_at = excluded.fetched_at
    `).run(endpoint, JSON.stringify(result), Date.now());
  }

  async function get(endpoint) {
    const cached = await readCache(endpoint);
    if (cached !== null) return cached;

    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      await bucket.take();
      try {
        const res = await fetchImpl(`${CODE_FORCES_API}${endpoint}`, {
          headers: { 'User-Agent': 'myCPC/1.0 (+https://github.com/Dev-By-Varshith/myCPC)' }
        });
        if (res.status === 429 || res.status >= 500) {
          lastError = new Error(`Codeforces API HTTP ${res.status}`);
          await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
          continue;
        }
        if (!res.ok) throw new Error(`Codeforces API HTTP ${res.status}`);
        const payload = await res.json();
        if (payload.status !== 'OK') {
          throw new Error(payload.comment || 'Codeforces API returned an error');
        }
        writeCache(endpoint, payload.result);
        return payload.result;
      } catch (err) {
        lastError = err;
        if (attempt === 2) break;
        await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
    throw lastError || new Error('Codeforces API request failed');
  }

  return { get, cfGet: get, clearCache: () => cacheDb && cacheDb.prepare('DELETE FROM cf_api_cache').run() };
}

module.exports = { createCfClient, TokenBucket };
