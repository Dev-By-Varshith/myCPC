# Architecture

myCPC is split into four primary runtimes plus optional infrastructure.

## Components

### Backend (`backend/`)

- **Server**: Fastify on port `3002`, CORS, rate limiting, WebSocket listener, and SQLite via `better-sqlite3`.
- **Database**: local SQLite file at `DATABASE_PATH` (default `backend/antigravity.db`). Tables include problems, solves, sessions, harness sessions, DNA reports, coach reports, upsolve queue, users, and encrypted secrets.
- **DNA pipeline**: normalizes session bundles, computes deterministic behavioral metrics and an archetype, and optionally calls an LLM for narrative enrichment.
- **Coach pipeline**: produces structured reports with mistakes and trends; falls back to deterministic templates when no provider is available.
- **Elo engine**: weighted per-topic updates for clean AC, editorial-assisted AC, and failures, plus decay and idempotent event handling.
- **Problem intelligence**: joins Codeforces metadata with personal solve history and returns `null` where evidence is missing.
- **Secrets**: AES-256-GCM at-rest envelopes for stored user keys and Codeforces credentials.

### VS Code Extension (`extension/`)

- Tracks editor activity, local test runs, verdicts, and session finalization.
- Sends session bundles to the backend and supports optional listener communication on port `10043`.
- Compiled output lives in `extension/dist/`.

### Chrome Extension (`chrome-extension/`)

- Manifest V3 content scripts for Codeforces, AtCoder, CSES, CodeChef, and Kattis.
- Uses the shared `content/ui.js` helper for consistent theme-aware panels, toasts, and messages.
- Sends passive events and problem-intelligence requests to the configured backend.

### Frontend (`frontend/`)

- Vite + React dashboard with a shared light/ICPC-inspired token palette.
- Views include DNA profile and history, cognitive fingerprint, coach report, and spaced upsolve queue.

### Optional Infrastructure (`infra/`, `experimental/`)

- `infra/ingestion-worker/`: Hono Cloudflare Worker that stores optional trace uploads in R2.
- `infra/schema.sql`: PostgreSQL schema blueprint for a future hosted deployment; the current backend uses SQLite.
- `experimental/engine/`: archived C++ research prototypes, not required to run myCPC.

## Data Flow

1. The VS Code or Chrome extension sends telemetry to the local backend.
2. The backend normalizes the payload, matches it to problem metadata, and stores it in SQLite.
3. Deterministic pipelines compute DNA fingerprints, Elo updates, coach reports, and upsolve schedules.
4. If configured, an LLM provider enhances narrative output; failures fall back to deterministic output.
5. The React dashboard reads the results from the backend.

## Design Principles

- **Local-first**: core analytics work on a laptop without cloud services.
- **Deterministic source of truth**: LLMs may explain but never invent scores or verdicts.
- **Honest unknowns**: missing evidence is represented as `null` or an explicit insufficient-data status.
- **No silent interruptions**: coaching stays out of the way while a user is actively coding.
