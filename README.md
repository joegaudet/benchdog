# Benchdog

<img src="docs/site/logo.svg" width="64" height="64" alt="" align="right" />

Feature flags for Ember, Rails, Django and Node. Benchdog has Flipper-style gates (boolean,
actors, groups, percentage of actors, percentage of time, expressions), variants and JSON values,
segments, environments, scheduled changes, approvals, an audit log and a control dashboard.
The dashboard knows the groups of your app, and it finds actors by name through a lookup
function that your host gives (the `audience` option of `@benchdog-ts/admin-api`).

A bench dog is a peg that you raise or drop into a hole in the workbench. When it is up, it holds
the work. When it is down, the bench is clear.

**Status:** the TypeScript packages are on npm as `@benchdog-ts/*`. The gems (`benchdog`,
`benchdog-rails`, `benchdog-flipper`) are on RubyGems, and the Python packages (`benchdog`,
`benchdog-django`) are on PyPI. The plan and the specification are in the
[knowledge base](https://joegaudet.com/benchdog/docs/index.html). Benchdog is part of
[Ember Workbench](https://joegaudet.com/ember-workbench/).

**Website:** [joegaudet.com/benchdog](https://joegaudet.com/benchdog/)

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
