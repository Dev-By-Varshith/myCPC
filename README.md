# myCPC

GitHub repository: [Dev-By-Varshith/myCPC](https://github.com/Dev-By-Varshith/myCPC)

myCPC is a local-first competitive programming cockpit: a VS Code companion, a browser extension, a Fastify + SQLite analytics backend, and a React dashboard that turn coding sessions into honest, inspectable training feedback.

The project is designed to work without any AI API keys. Deterministic analytics (session behavior, Elo updates, DNA fingerprints, problem lookups, spaced upsolve scheduling, and Socratic coaching fallbacks) always remain available. Optional LLM providers (Gemini, Groq, NVIDIA NIM, or a local Ollama server) can enrich coaching but never replace the deterministic source of truth.

## Features

- **Session telemetry**: captures editor activity, local test runs, verdicts, and submission outcomes from the VS Code extension.
- **Deterministic DNA analysis**: computes planning, thrashing, red-flag, tilt, and archetype signals from session timelines, plus a Socratic question and micro-drill.
- **Topic Elo**: tracks per-tag progress with weighted outcomes for clean AC, editorial-assisted AC, and failures, with idempotent updates.
- **Spaced upsolve queue**: schedules failed problems on a 3-day, 7-day, and 21-day review path with pass/fail rescheduling.
- **Problem intelligence**: combines Codeforces difficulty/tags with a user's own solve history and honest `null` values when evidence is missing.
- **Chrome telemetry bridge**: passive capture from Codeforces, AtCoder, CSES, CodeChef, and Kattis without blocking judge pages.
- **Coach reports**: deterministic reports by default; optional LLM-enhanced coaching when the user configures a provider.
- **Local-first privacy**: telemetry lives in local SQLite/JSON storage. BYOK API keys are encrypted at rest with AES-256-GCM.
- **Demo Mode**: append `?demo=true` to the dashboard URL to explore clearly badged sample data. Live mode never shows mock data.

## Architecture

```text
VS Code extension (extension/)
        |
        | HTTP session bundles and WebSocket/problem events
        v
Fastify API + SQLite (backend/, default http://localhost:3002)
        ^
        | problem intelligence, passive events, telemetry
Chrome extension (chrome-extension/)

React dashboard (frontend/, default http://localhost:5173)
        |
        +-- reads DNA profile, history, coach reports, upsolve queue
```

Core modules:

- `backend/server.js`: Fastify routes, SQLite schema, encrypted secrets, problem intelligence, passive events, reports.
- `backend/dna_pipeline.js`: deterministic and optional-LLM DNA analysis.
- `backend/coach_pipeline.js`: coach report generation with deterministic fallback.
- `backend/elo_engine.js`: per-tag Elo updates and mastery decay.
- `backend/harness.js`: session bundle normalization, passive-event matching, upsolve scheduling.
- `backend/llm.js`: provider selection, prompt sanitization, and OpenAI-compatible/Gemini/Ollama calls.
- `extension/`: VS Code extension source and compiled `dist/`.
- `chrome-extension/`: Manifest V3 browser extension for judge platforms.
- `frontend/`: Vite + React dashboard.
- `infra/`: optional Cloudflare ingestion worker and PostgreSQL schema blueprint.
- `experimental/engine/`: archived C++ research prototypes, not part of the default runtime.

## Prerequisites

- Node.js 20 or newer (tested on modern Node 20/22+)
- npm 10 or newer
- Linux, macOS, or Windows
- Optional: a local Ollama server or Gemini/Groq/NVIDIA API key

## Quick Start

```bash
# 1. Install root tooling and workspace dependencies
npm ci

# 2. Create local backend environment
cp backend/.env.example backend/.env

# 3. Start backend (:3002) and frontend (:5173) together
npm run dev
```

Development mode auto-generates strong local `JWT_SECRET`, `ADMIN_SECRET`, and `CF_ENCRYPTION_KEY` values in `backend/.env` when they are missing or placeholders. In production (`NODE_ENV=production`) startup fails unless valid secrets are provided.

### VS Code Extension

```bash
cd extension
npm ci
npm run compile
```

Open `extension/` in VS Code, press `F5`, then set `mycpc.backendUrl` and `mycpc.cfHandle` in settings. The extension connects to the local backend and optional listener on port `10043`.

### Chrome Extension

```bash
cp chrome-extension/config.example.js chrome-extension/config.js
```

Edit `backendUrl` in `chrome-extension/config.js`, then open `chrome://extensions/`, enable Developer Mode, choose **Load unpacked**, and select `chrome-extension/`.

#### Troubleshooting

- **`listenerUrl` configuration:** `chrome-extension/config.js` (copied from `config.example.js`) defines both `backendUrl` (default `http://localhost:3002`) and `listenerUrl` (default `http://localhost:10043`). Unlike `backendUrl` (which can be overridden from the extension popup), `listenerUrl` has **no popup UI setting, no `chrome.storage` override, and no fallback value** if omitted. It is read by:
  - `chrome-extension/background.js` (`POST` on `SEND_TO_VSCODE`)
  - `chrome-extension/popup/popup.js` (`HEAD` connection check, 1000 ms timeout)
  - `chrome-extension/sidebar/sidebar.js` (`HEAD` connection check, 800 ms timeout)

  Keep `listenerUrl` present in `chrome-extension/config.js` and ensure the VS Code extension listener is running on port `10043`. If you change the listener port, also update `host_permissions` (`"http://localhost:10043/*"`) in `chrome-extension/manifest.json`.
- **Confirm the extension loads without icon errors:** On `chrome://extensions/`, verify the extension card shows the myCPC icon with no red **Errors** button or missing-asset warnings (`chrome-extension/icons/` should contain `icon16.png`, `icon32.png`, `icon48.png`, and `icon128.png`).
- **Confirm there are no service-worker errors:** Click the **Service worker** inspect link on the extension card and check the **Console** tab. If you see a failed import for `./config.js`, make sure you copied `chrome-extension/config.example.js` to `chrome-extension/config.js` and click the reload icon on the extension card.

### Production Build

```bash
npm run build
npm --prefix backend start
```

Serve `frontend/dist/` with your preferred static host and point `VITE_BACKEND_URL` at the backend.

## Configuration

Backend variables are documented in `backend/.env.example`.

| Variable | Purpose |
| --- | --- |
| `PORT` | Backend port, default `3002` |
| `DATABASE_PATH` | SQLite path, default `backend/antigravity.db` |
| `ALLOWED_ORIGINS` | Comma-separated CORS origins |
| `JWT_SECRET` | JWT signing secret; required in production |
| `ADMIN_SECRET` | Admin endpoint secret; required in production |
| `CF_ENCRYPTION_KEY` | AES key material for encrypted secrets; required in production |
| `LLM_PROVIDER` | Optional forced provider: `gemini`, `groq`, `nvidia`, `ollama` |
| `GEMINI_API_KEY` / `GROQ_API_KEY` / `NVIDIA_API_KEY` | Optional backend LLM credentials |
| `OLLAMA_ENABLED` / `OLLAMA_URL` / `OLLAMA_MODEL` | Optional local Ollama settings |

Users can also store a per-user Gemini key through the DNA dashboard; it is encrypted at rest and never returned in plaintext by status endpoints.

## Verification

```bash
npm run verify:harness               # backend end-to-end deterministic harness suite
npm run verify:extension             # TypeScript compile for the VS Code extension
npm --prefix extension run compile   # direct VS Code extension compile
npm --prefix frontend run lint       # frontend ESLint checks
npm run build                        # production frontend build
```

The harness uses an isolated temporary SQLite database and starts the backend on a test port. It checks Elo weighting and idempotency, deterministic DNA analysis and reports, encrypted BYOK storage, problem intelligence, passive-event matching, upsolve intervals, and coach fallbacks.

## Privacy and Data

- Session records, DNA reports, and upsolve state are stored in local SQLite at `DATABASE_PATH`.
- Chrome extension telemetry is only forwarded to the configured backend URL.
- No LLM call is made unless a provider is configured or a key is supplied.
- The default `.gitignore` excludes local databases, browser profiles, and environment files.
- Do not commit `backend/.env`, `backend/antigravity.db`, `backend/cf_profile/`, or `chrome-extension/config.js`.

See `docs/PRIVACY.md` for details.

## Docker

```bash
docker compose up --build
```

The backend container exposes port `3002` and persists its SQLite database in the local `./data` directory. Provide production secrets through `backend/.env` or your orchestrator.

## Contributing

See `CONTRIBUTING.md`. Security reports should follow `SECURITY.md`.

## License

Licensed under the Apache License 2.0. See `LICENSE` and `COPYRIGHT.md`.

myCPC is an independent project and is not affiliated with Codeforces, AtCoder, CodeChef, CSES, Kattis, Google, or any judge platform.
