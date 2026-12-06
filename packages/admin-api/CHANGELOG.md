# @benchdog-ts/admin-api

## 0.5.0

### Patch Changes

- @benchdog-ts/core@0.5.0

## 0.4.0

### Patch Changes

- @benchdog-ts/core@0.4.0

## 0.3.0

### Minor Changes

- e7a2ab9: An `audience` option for the admin API, with three new routes for the dashboard. `GET /audience` lists the known groups (with the flags that use each one) and the actor types. `GET /actors` finds actors by text or by exact ids, through the `lookupActors` function of the host. `GET /flags/<key>/check` says if a flag is on for one actor, and why. Flag evaluation does not change.

### Patch Changes

- @benchdog-ts/core@0.3.0

## 0.2.0

### Minor Changes

- 7dc0ed3: Code references: `benchdog refs --json` and `--path`, the admin API `references` option and `GET /references`, and a Code references card on the dashboard flag page with links that open each reference in an editor.

### Patch Changes

- @benchdog-ts/core@0.2.0

## 0.1.0

### Minor Changes

- ef2e4d9: The first release of Benchdog for TypeScript: the core evaluator and audit chain, the admin API and dashboard, the Prisma store, the Redis cache, the Express, Hono, Fastify, Next.js, Remix and NestJS hosts, the Ember addon, the browser client, React, Vue and Svelte, and the OpenFeature providers.

### Patch Changes

- Updated dependencies [ef2e4d9]
  - @benchdog-ts/core@0.1.0
