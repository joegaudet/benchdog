# @benchdog-ts/dashboard

## 0.3.0

### Minor Changes

- e7a2ab9: The flag page has a new form, and the dashboard has an Audience page. Actors are chips that show the type, the id and the name, with a search through the actor lookup of the host. Groups are check boxes from the list that the app registers. The rollout has sliders, and one save bar shows the count of changes. A side column says who gets the flag now, and checks one actor. The expression builder shows each condition as one row with the same columns, one "Add" menu, the expression in plain words, and a Builder and JSON toggle. Rules are compact rows that open for an edit. The Audience page lists the groups and the actor types. A backend with no audience API gets actor ids and group names as text.

## 0.2.0

### Minor Changes

- 7dc0ed3: Code references: `benchdog refs --json` and `--path`, the admin API `references` option and `GET /references`, and a Code references card on the dashboard flag page with links that open each reference in an editor.
- 7dc0ed3: A rule editor for the expression gate, the targeting rules and the segments, with nested Match all / Match any groups and a JSON fallback. A new Segments page lists, creates, edits and deletes segments. The demo no longer resets its store after each save.

## 0.1.0

### Minor Changes

- ef2e4d9: The first release of Benchdog for TypeScript: the core evaluator and audit chain, the admin API and dashboard, the Prisma store, the Redis cache, the Express, Hono, Fastify, Next.js, Remix and NestJS hosts, the Ember addon, the browser client, React, Vue and Svelte, and the OpenFeature providers.
