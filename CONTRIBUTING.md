# Contributing

Benchdog is one repo with three languages. The TypeScript packages use a pnpm workspace and
Node 22.12 or later. The Ruby gem uses Bundler and Ruby 3.3 or later. The Python package uses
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
pnpm test:ember      # QUnit in headless Chrome: test-apps/ember, the dashboard and docs-app
pnpm ruby:check      # RuboCop, Steep, RSpec in ruby/benchdog (run bundle install first)
pnpm python:check    # Ruff, mypy, pytest in python/benchdog
```

Packages import the **built** output of other packages. Run `pnpm build` after a change to
`@benchdog-ts/core`, before you test a package that uses it.

## The site and the guide

The guide is `docs-app` (Ember and Kolay). Its scripts run on Node 24 (`devEngines` in its
`package.json`); pnpm downloads that Node. To build the site in `_site/`:

```bash
pnpm build
pnpm guide:build     # docs-app into docs/site/guide and docs/site/404.html
pnpm site:build      # docs/site and the dashboard demo into _site/
```

`pnpm guide:start` serves the guide with live reload.

## Databases

`pnpm test` needs no database: the Prisma store runs on SQLite, and the Redis cache runs on a
stand-in. `pnpm test:databases` runs the same contract on real servers. Each URL is required:

```bash
export BENCHDOG_TEST_POSTGRES_URL=postgresql://localhost:5432/benchdog_test
export BENCHDOG_TEST_MYSQL_URL=mysql://root:benchdog@127.0.0.1:33306/benchdog
export BENCHDOG_TEST_REDIS_URL=redis://127.0.0.1:16379
pnpm build && pnpm test:databases
```

To start MySQL and Redis for a test run:

```bash
docker run -d --rm --name benchdog-mysql -e MYSQL_ROOT_PASSWORD=benchdog -e MYSQL_DATABASE=benchdog -p 33306:3306 mysql:8.4
redis-server --port 16379 --save '' --appendonly no
```

The tests create their tables with `prisma db push`. Use a database for tests only.

## Observe

`pnpm test:observe` runs the Observe tests that need ClickHouse, the OTel Collector and Docker:
the schema, the store contract through the Collector, and the redaction vectors in a real
Collector. Start the self-host stack first. It is the same stack that users run:

```bash
docker compose -f collector/docker-compose.yml up -d --wait
export BENCHDOG_TEST_CLICKHOUSE_URL=http://benchdog:benchdog@127.0.0.1:8123
export BENCHDOG_TEST_OTLP_URL=http://127.0.0.1:4318
export BENCHDOG_TEST_COLLECTOR_IMAGE=otel/opentelemetry-collector-contrib:0.165.0
pnpm build && pnpm test:observe
```

`collector/otelcol.yaml` is the output of `collectorYaml(COMPOSE_COLLECTOR)`. A test fails when
it is old. To write it again: `node packages/cli/dist/bin.js collector-config >
collector/otelcol.yaml`.

## Authz servers

The Authz engine and identity tests need OPA, Cerbos, OpenFGA and an OIDC stand-in
(`mock-oauth2-server`). `pnpm test` does not need them. To run them:

```bash
sh scripts/authz-services.sh start
eval "$(sh scripts/authz-services.sh env)"
pnpm build && pnpm test:authz-services
sh scripts/authz-services.sh stop
```

When `ghcr.io` is not available, set `BENCHDOG_CERBOS_IMAGE=cerbos/cerbos:0.58.0` (Docker Hub).
`mock-oauth2-server` also runs from its Maven Central jars:
`java -cp "lib/*" no.nav.security.mock.oauth2.StandaloneMockOAuth2ServerKt` with
`SERVER_PORT=18090` (get `lib/` with `mvn dependency:copy-dependencies` for
`no.nav.security:mock-oauth2-server:7.0.2`).

The live IdP tests (Auth0, Clerk, WorkOS) need the `BENCHDOG_LIVE_<IDP>_*` secrets. With no
secrets, they do not run.

## The spec and the vectors

`spec/VERSION` holds the spec version. Each core has a `SPEC_VERSION` constant, and its tests
check the constant against that file. When you change the spec, change the version, the vectors and
all three cores in the same PR.

### The oracles

The expected results in `spec/vectors/` do not come from Benchdog's own code:

- `spec/tools/flipper-oracle.rb` checks each Flipper-compatible case against the real Flipper
  gem, and writes `spec/vectors/bucket.json`. Run it after a change to `spec/vectors/eval/`:

  ```bash
  gem install flipper -v 1.5.1 --no-document --install-dir /tmp/flipper-gems
  GEM_HOME=/tmp/flipper-gems ruby spec/tools/flipper-oracle.rb
  ```

- `spec/tools/audit-vectors.py` writes `spec/vectors/audit.json` with the Python standard
  library: `python3 spec/tools/audit-vectors.py`.

- `spec/tools/authz-oracle.rego` checks `spec/vectors/authz/{decide,plan,merge}.json` with OPA in
  Docker. It is a separate statement of SPEC section 11 in Rego. Run it after a change to those
  files: `sh spec/tools/authz-oracle.sh`. The `claims` vectors come from the vendor docs. Each
  IdP in `claims.json` has the docs URL and the date.

`scripts/spec.test.mjs` (in `pnpm test`) checks the vectors against the JSON Schemas, and checks
`spec/openapi.yaml`.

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
