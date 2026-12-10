# Benchdog

<img src="docs/site/logo.svg" width="64" height="64" alt="" align="right" />

Feature flags, experiments, APM and access control for Ember, Rails, Django and Node, in one
dashboard on your own servers.

- **Feature flags:** Flipper-style gates (boolean, actors, groups, percentage of actors,
  percentage of time, expressions), variants and JSON values, segments, environments, scheduled
  changes, approvals and stale flags.
- **Experiments:** a variant flag, a primary metric and guardrails, with always-valid p-values
  (mSPRT), CUPED and a sample-ratio check. A harmful guardrail sets the flag back to the control.
- **Observe (APM):** traces, logs, errors as issues, front-end RUM, masked session replay,
  typed events, consent and alerts, on the OpenTelemetry Collector and ClickHouse that you run.
- **Authz:** RBAC, ABAC and user management for your app. The login stays in your auth library
  (Auth0, Clerk, WorkOS, Supabase, Firebase or OIDC). The built-in engine, Casbin, OPA, Cerbos or
  OpenFGA makes each decision. Query plans become Prisma, Drizzle, Arel or Django filters.

The dashboard knows the groups of your app, and it finds actors by name through a lookup function
that your host gives (the `audience` option of `@benchdog-ts/admin-api`). Changes to flags
(experiment stops too), roles and grants go to an audit log with a SHA-256 hash chain. Observe
settings have their own append-only audit log.

A bench dog is a peg that you raise or drop into a hole in the workbench. When it is up, it holds
the work. When it is down, the bench is clear.

**Status:** the flag packages are on npm as `@benchdog-ts/*`. The gems (`benchdog`,
`benchdog-rails`, `benchdog-flipper`) are on RubyGems, and the Python packages (`benchdog`,
`benchdog-django`) are on PyPI. Experiments, Observe and Authz are on `main`, and come in the
next release. The plan and the specification are in the
[knowledge base](https://ember-workbench.dev/benchdog/docs/index.html). Benchdog is part of
[Ember Workbench](https://ember-workbench.dev/).

**Website:** [ember-workbench.dev/benchdog](https://ember-workbench.dev/benchdog/)

## Layout

| Path              | What it holds                                                    |
| ----------------- | ---------------------------------------------------------------- |
| `spec/`           | The JSON schemas and the shared test vectors.                    |
| `docs/prd/`       | The plan and the specification, as skillsaw pages.               |
| `packages/`       | The TypeScript packages (`@benchdog-ts/*`), in a pnpm workspace. |
| `ruby/benchdog`   | The Ruby gem.                                                    |
| `python/benchdog` | The Python package.                                              |
| `docs/site`       | The landing page.                                                |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

MIT. See [LICENSE](LICENSE).
