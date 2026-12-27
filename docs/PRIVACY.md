# Privacy and Data Handling

myCPC is local-first by default.

## What Is Stored

- Session telemetry and harness bundles sent from the VS Code extension.
- Passive events and problem-intelligence requests from the Chrome extension.
- Derived DNA fingerprints, post-AC reflections, Socratic hypotheses, coach reports, topic Elo state, and upsolve queue entries.
- User account records and, if configured, encrypted API credentials.

By default these records are stored in a local SQLite database at `backend/antigravity.db` (or the path in `DATABASE_PATH`). The VS Code extension may also keep local session files under `.mycpc/`.

## What Leaves Your Machine

- If the backend URL points to a remote host, extension and dashboard traffic goes to that host.
- If you configure an LLM provider (Gemini, Groq, NVIDIA NIM, or Ollama), sanitized session summaries and prompts are sent to that provider. Ollama can remain fully local.
- No LLM request is made when no provider is configured.
- Demo Mode (`?demo=true`) uses only client-side sample data and never contacts the backend or an LLM provider.

## Secrets

- Backend secrets (`JWT_SECRET`, `ADMIN_SECRET`, `CF_ENCRYPTION_KEY`) are read from environment variables and generated locally for development only.
- User-provided Gemini keys stored through the dashboard are encrypted at rest using AES-256-GCM and are not returned by quota/status endpoints.
- Codeforces session cookies and CSRF tokens are sensitive and should be treated like passwords.

## Local Files To Keep Private

Never commit or share:

- `backend/.env`
- `backend/antigravity.db` and any `*.db` / `*.sqlite` files
- `backend/cf_profile/`
- `chrome-extension/config.js`
- `.mycpc/` local session exports
- Any screenshot or dump containing account handles, cookies, or private submissions

## Deleting Data

Stop the backend and delete the SQLite database file (and `.mycpc/` if present) to remove local telemetry. Remove any configured provider keys from the dashboard and environment files. For deployed or forked instances, also rotate server secrets and revoke API keys.

## Telemetry

myCPC does not include third-party analytics or advertising SDKs. The optional Cloudflare ingestion worker only stores traces you explicitly send to it.
