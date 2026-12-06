## What and why

<!-- What changes, and the problem it solves. Which plan phase it belongs to. -->

## Checks

- [ ] `pnpm format:check && pnpm build && pnpm lint && pnpm typecheck && pnpm test`
- [ ] `pnpm ruby:check` and `pnpm python:check`, if Ruby or Python changed
- [ ] The spec version, the vectors and all three cores changed together, if the spec changed
- [ ] `pnpm changeset` added, if a published package changed
- [ ] The plan (`docs/prd/2026-12-01-benchdog-plan/index.html`) updated, with a changelog row, if a decision changed
