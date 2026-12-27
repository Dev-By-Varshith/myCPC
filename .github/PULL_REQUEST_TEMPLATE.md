## Summary

Describe the change and why it is needed.

## Type of Change

- [ ] Bug fix
- [ ] Feature
- [ ] Refactor / cleanup
- [ ] Documentation
- [ ] Chore / CI

## Verification

- [ ] `npm run verify:harness`
- [ ] `npm --prefix extension run compile` (or `npx tsc --noEmit` in `extension/`)
- [ ] `npm --prefix frontend run lint`
- [ ] `npm run build`
- [ ] `node --check` on touched Chrome extension JS files (if applicable)

## Privacy and Secrets

- [ ] No secrets, `.env` files, API keys, cookies, or tokens are included.
- [ ] No local databases (`*.db`, `*.sqlite`), `backend/cf_profile/`, `.mycpc/`, `chrome-extension/config.js`, `frontend/.env`, or `.vsix` files are included.
- [ ] Logs and screenshots are sanitized.
- [ ] Deterministic analytics still work without API keys, and `docs/PRIVACY.md` is updated if data handling changed.

## Linked Issue

Closes #
