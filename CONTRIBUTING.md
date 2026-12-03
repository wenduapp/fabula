# Contributing to Fabula

Thanks for helping improve Fabula. Bug reports, documentation fixes, tests, and focused feature proposals are welcome.

## Before you start

- Read the [README](README.md), [architecture](docs/architecture.md), and [security model](docs/security.md).
- Search existing issues before opening a new one.
- Discuss substantial API, schema, or security changes before implementing them.
- Do not include credentials, customer data, or private transcripts in issues or commits.

## Development setup

1. Install Node.js 22 or newer.
2. Run `npm install`.
3. Run `npm run check` and `npm test`.
4. For integration work, configure a separate development Supabase project using `.env.example` and the ordered migrations.

The default tests mock Supabase and do not need credentials. Never run tests against a production database.

## Code conventions

- JavaScript uses ES modules and the existing style in `server.js` and `lib/domain.js`.
- Keep runtime dependencies to a minimum.
- Validate untrusted input at API boundaries.
- Preserve Workspace isolation in every query and function.
- Never update State outside explicit `state_ops`.
- Never create Memory without Event and Evidence.
- Never store or log plaintext API Keys.
- Keep browser code free of database credentials.
- Update documentation and examples when changing public behavior.

## Database changes

- Add a new numbered migration; do not rewrite an already-applied migration.
- Make migrations idempotent where practical.
- Test on a fresh database and on the previous release schema.
- Include RLS policies and revoke unnecessary direct writes.
- Review `SECURITY DEFINER` functions, execute grants, and fixed `search_path`.
- Update the migration order documentation if the release sequence changes.

## Pull request checklist

- [ ] The change solves one clear problem.
- [ ] `npm run check` passes.
- [ ] `npm test` passes.
- [ ] Relevant integration behavior was verified.
- [ ] Documentation and examples are updated.
- [ ] No secrets or personal data are included.
- [ ] The PR description explains behavior, risk, and verification.

## Commit messages

Use a short, imperative subject, optionally prefixed by type:

```text
fix: reject cross-workspace evidence references
docs: clarify MCP setup
feat: add memory expiration example
```

## Code of conduct

Be respectful, assume good intent, critique ideas rather than people, and help maintain a welcoming environment. Harassment, discrimination, threats, and publication of private information are not acceptable.

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE).
