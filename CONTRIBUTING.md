# Contributing

Benchdog is one repo with three languages. The TypeScript packages use a pnpm workspace and
Node 22.12 or later. The Ruby gem uses Bundler and Ruby 3.2 or later. The Python package uses
uv and Python 3.11 or later.

## The gate

Run all of these before you push. CI runs the same checks.

```bash
pnpm install
pnpm format:check
pnpm build
pnpm lint
pnpm typecheck
pnpm test            # Vitest for the packages, node:test for scripts/ (site and publish)
pnpm ruby:check      # RuboCop, Steep, RSpec in ruby/benchdog (run bundle install first)
pnpm python:check    # Ruff, mypy, pytest in python/benchdog
```

Packages import the **built** output of other packages. Run `pnpm build` after a change to
`@benchdog-ts/core`, before you test a package that uses it.

## The spec and the vectors

`spec/VERSION` holds the spec version. Each core has a `SPEC_VERSION` constant, and its tests
check the constant against that file. When you change the spec, change the version, the vectors and
all three cores in the same PR.

## The website

`docs/site` is the landing page. `pages.yml` publishes it to `joegaudet.com/benchdog/` after a
push to `main`. To see it on your computer:

```bash
python3 -m http.server 8791 --directory docs/site   # http://localhost:8791/
```

## Releasing

A tag starts a release. A merge does not publish anything.

1. A PR that changes a published npm package has a changeset (`pnpm changeset`). While
   changesets are on `main`, CI keeps a "chore: version packages" PR open.
2. Merge that PR.
3. Run the release command from the `oss-release` skill. It tags, waits for `release.yml`, and
   publishes what CI cannot.

`release.yml` publishes with OIDC trusted publishing and provenance, through
`scripts/publish.mjs`. A new package name publishes once through `bootstrap-publish.yml` (its
header has the steps). After that, set `joegaudet/benchdog` / `release.yml` as the package's
trusted publisher on npmjs.com.

RubyGems and PyPI releases come in Phase 10 of the plan. Until then, the gem and the Python
package are not published.
