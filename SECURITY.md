# Security Policy

This policy applies to the [myCPC repository](https://github.com/Dev-By-Varshith/myCPC).

## Reporting a Vulnerability

Please report suspected security issues privately to `mycpc.hq@gmail.com`. Include:

- a description of the issue and affected component;
- steps to reproduce;
- possible impact;
- any suggested mitigation.

Do not open a public issue, publish proof-of-concept details, or include real user credentials or database dumps. We aim to acknowledge reports within a reasonable time and coordinate a fix before disclosure.

## Scope

Security-relevant areas include:

- authentication and authorization in `backend/server.js`;
- encryption of stored Codeforces credentials and user API keys;
- handling of `.env`, SQLite databases, browser profiles, and exports;
- Chrome extension content-script messaging and page-data handling;
- VS Code extension submission and telemetry flows;
- optional Cloudflare ingestion worker and deployment configuration.

## Operational Guidance

- Run production with `NODE_ENV=production` and explicit high-entropy `JWT_SECRET`, `ADMIN_SECRET`, and `CF_ENCRYPTION_KEY` values.
- Restrict `ALLOWED_ORIGINS` to trusted dashboard origins.
- Do not expose the backend directly to the public internet without authentication, rate limiting, and TLS termination.
- Treat Codeforces session cookies and CSRF tokens as passwords.
- Rotate any credential that may have been committed or logged.
