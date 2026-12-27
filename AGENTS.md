# Contributor and Agent Guidance

myCPC is a local-first competitive programming cockpit. Keep changes small, honest, and consistent with existing patterns.

## Project Layout

- `backend/`: Fastify + SQLite local-first API (default `http://localhost:3002`). Core logic lives in `server.js`, `harness.js`, `dna_pipeline.js`, `coach_pipeline.js`, `elo_engine.js`, `cf_client.js`, and `llm.js`.
- `frontend/`: Vite + React dashboard (default `http://localhost:5173`).
- `extension/`: VS Code TypeScript extension. Source in `src/`, compiled output in `dist/`.
- `chrome-extension/`: Manifest V3 browser extension for passive judge telemetry.
- `infra/`: optional Cloudflare ingestion worker and deployment blueprints.
- `docs/`: architecture and privacy documentation.
- `experimental/`: archived prototypes; not part of the default runtime.

## Local-First Rules

- Deterministic analytics must work with zero API keys: session/DNA analysis, Elo, upsolve scheduling, problem lookups, and coach fallbacks.
- LLM calls are opt-in only via BYOK, Gemini, Groq, NVIDIA NIM, or a local Ollama server. Every LLM feature needs a deterministic fallback.
- Never fabricate live data. Mock or sample data belongs only in Demo Mode, enabled explicitly with `?demo=true`, and must show a visible sample badge. Live mode must show real data or honest `null` values.
- Do not add unsolicited popups or interruptions during active coding.

## Commands

Root (`C:\Users\varsh\CP_WEB`):

```powershell
npm run dev                 # backend + frontend together
npm run build               # production frontend build
npm run verify:harness      # deterministic backend end-to-end harness
npm run verify:extension    # compile VS Code extension
```

Per package:

```powershell
npm --prefix frontend run lint
npm --prefix extension run compile
# from extension/:
npx tsc --noEmit
```

For Chrome extension JavaScript changes, syntax-check every touched file:

```powershell
node --check chrome-extension/background.js
node --check chrome-extension/content/<file>.js
node --check chrome-extension/popup/popup.js
node --check chrome-extension/sidebar/sidebar.js
```

## Never Commit Secrets or Local Artifacts

- `backend/.env`
- `backend/antigravity.db`
- `backend/cf_profile/`
- `chrome-extension/config.js`
- `frontend/.env`
- `.mycpc/`
- `*.db`, `*.sqlite`
- `.vsix`

Also avoid committing screenshots, logs, or dumps containing handles, cookies, or private submissions.

## Code Style

- Match existing patterns in the touched package; avoid unrelated reformatting.
- Do not add unnecessary comments; prefer clear names and small functions.
- Preserve deterministic fallbacks and honest `null`/unknown values.
- Keep `docs/PRIVACY.md` accurate whenever storage, network calls, or provider behavior changes.
- Update docs and configuration examples when behavior or settings change.

## Before Opening a PR

- Run the relevant checks: `npm run verify:harness`, `npm --prefix extension run compile`, `npm --prefix frontend run lint`, `npm run build`, and `node --check` for touched Chrome extension JS.
- Confirm no secrets, databases, browser profiles, or `.vsix` artifacts are staged.
- Do not commit, push, or open a PR unless explicitly asked.
