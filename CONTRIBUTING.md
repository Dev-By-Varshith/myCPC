# Contributing

Thanks for helping improve myCPC. Contributions are welcome under the Apache License 2.0.

## Development Flow

1. Open an issue or describe the problem before starting a large change.
2. Fork the repository and create a topic branch from `main`.
3. Keep changes focused and include tests or verification steps.
4. Open a pull request with a clear summary and any relevant screenshots or logs.

## Local Checks

```bash
npm ci
npm run verify:harness
npm --prefix extension ci
npm run verify:extension
npm --prefix frontend ci
npm run build
```

If you touch frontend components you are responsible for keeping them lint-clean. Prefer fixing lint issues in files you modify rather than adding broad disables.

## Coding Guidelines

- Keep analytics deterministic by default. Any LLM-assisted feature must have a deterministic fallback and must never fabricate metrics.
- Do not add unsolicited popups or "silent coach" interruptions during active coding.
- Never commit secrets, API keys, `.env` files, local SQLite databases, browser profiles, or screenshots containing account data.
- Preserve ASCII-safe source where practical and avoid introducing unrelated reformatting.
- Keep API responses honest: use `null` for unknown values rather than placeholder scores or verdicts.

## Commits and Pull Requests

- Write short, descriptive commit messages.
- Use `npm ci` when reproducing dependency trees.
- Update documentation when behavior, configuration, or privacy handling changes.
- Link related issues in the pull request description.

## Security

Do not open public issues for vulnerabilities. Follow `SECURITY.md` instead.
