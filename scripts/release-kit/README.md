# The Ember Workbench release kit

Each package of the Workbench tools publishes only through OIDC trusted publishing. This kit
gives each tool repo the same release workflow and the same scripts.

This folder is the source. Each Workbench repo has a copy at `scripts/release-kit/`, and its own
settings in `release-kit.json` at its root. Do not edit a copy. Change the source, then update
each repo. The footer kit (`../footer/`) uses the same pattern.

## When is a package done

A package is done when all four are true:

1. Trust is set. The registry names `joegaudet/<repo>` and the workflow `release.yml` as the
   trusted publisher.
2. The latest version came through OIDC. It has provenance (npm) or an attestation (PyPI,
   RubyGems.org).
3. No token can publish it. On npm, the package has "Require two-factor authentication and
   disallow tokens". On PyPI and RubyGems.org, no API token has a scope for it.
4. No token is stored. The repo and its environments have no `NPM_TOKEN`, `PYPI_TOKEN` or
   `RUBYGEMS_API_KEY` secret, and `bootstrap-publish.yml` is gone.

`audit.mjs` checks rule 2 and the files of rule 4. With a token that can read secrets, it also
checks the secrets. Rules 1 and 3 are not visible from outside: `npm trust list <package>` shows
the trust of a package.

## The files

| File                    | What it does                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `release-kit.mjs`       | Writes `.github/workflows/release.yml` from the template. `--check` fails when the repo is not current. `--from` copies the kit. |
| `templates/release.yml` | The one release workflow: the version PR, the npm job, and the optional PyPI and RubyGems jobs.                            |
| `publish.mjs`           | Publishes each npm package that is not on the registry: `pnpm pack`, then `npm publish --provenance`.                      |
| `publish-plan.mjs`      | The decisions of `publish.mjs`: the order, the preflight, and what to skip after a failure.                                |
| `unpublished.mjs`       | Keeps only the built sdists, wheels and gems that PyPI or RubyGems.org do not have.                                        |
| `trust.mjs`             | Sets trust on each npm package (dry run by default). Prints the PyPI and RubyGems.org forms. `--lockdown` disallows tokens.  |
| `claim.mjs`             | Claims a new npm name with a 0.0.0 stub from your laptop, then sets trust. It replaces `bootstrap-publish.yml`.            |
| `audit.mjs`             | Shows how the latest version of each package was published. `--check` fails when a package is not done.                    |
| `registry.mjs`          | The shared parts: `release-kit.json`, the packages of a repo, and the registry queries.                                    |

The tests are in `_tests/release-kit/` of joegaudet.github.io. Run `npm run test:release-kit`
in `_tests/`.

## The settings: release-kit.json

```json
{
  "repo": "joegaudet/ember-lattice",
  "node": "24.11.1",
  "npm": { "packages": "packages/*", "tag": "fixed", "legalFiles": ["LICENSE.md", "NOTICE"] },
  "pages": false,
  "prebuild": "(cd wasm/ironcalc-wasi && rustup toolchain install) && pnpm prepack:native",
  "pypi": [{ "dir": "python/lattice-grid", "name": "lattice-grid" }],
  "rubygems": [{ "dir": "ruby/lattice-grid", "name": "lattice-grid" }]
}
```

| Key              | Default        | Meaning                                                                                              |
| ---------------- | -------------- | ---------------------------------------------------------------------------------------------------- |
| `repo`           | (required)     | `owner/name` on GitHub. The trusted publishers name it.                                              |
| `node`           | `"24"`         | The Node version of the jobs.                                                                        |
| `npm.packages`   | (required)     | The folder of the npm packages, and `/*`. Each folder with a public `package.json` publishes.        |
| `npm.tag`        | `"fixed"`      | The `v*` tag must be the version of each public package. Only `fixed` is supported.                  |
| `npm.build`      | `"pnpm build"` | The build before the publish.                                                                        |
| `npm.legalFiles` | none           | The files that each tarball must have, such as the licence and the notices of ported code.           |
| `pages`          | `false`        | After the npm publish, start `pages.yml` on `main`.                                                  |
| `prebuild`       | none           | A command that runs before the PyPI and RubyGems builds, after `pnpm install`.                       |
| `pypi`           | none           | The Python packages: the folder with `pyproject.toml`, and the PyPI name.                            |
| `rubygems`       | none           | The gems: the folder, the gem name, and `gemspec` when the file is not `<name>.gemspec`.             |

The versions of the Python packages and the gems are not tied to the `v*` tag. A release builds
them, and publishes only a version that the registry does not have. With nothing new, the
publish job does not run.

## Adopt the kit in a repo

1. Write `release-kit.json` at the root.
2. Copy the kit and write the workflow:

   ```bash
   node <this folder>/release-kit.mjs --from <this folder or its raw URL>
   ```

   The raw URL is
   `https://raw.githubusercontent.com/joegaudet/joegaudet.github.io/master/ember-workbench/release-kit/`.
3. Delete `.github/workflows/bootstrap-publish.yml`, `scripts/publish.mjs`,
   `scripts/publish-plan.mjs` and `scripts/publish-plan.test.mjs`.
4. Set the `release` script of `package.json` to `pnpm build && node scripts/release-kit/publish.mjs`.
5. Add `scripts/release-kit/` and `.github/workflows/release.yml` to `.prettierignore`, and
   `scripts/release-kit/**` to the lint ignores. A formatter that changes the copy makes the
   check fail.
6. Add a test that runs the check, for example `scripts/release-kit.test.mjs`:

   ```js
   import assert from 'node:assert/strict'
   import { test } from 'node:test'
   import { fileURLToPath } from 'node:url'
   import { check } from './release-kit/release-kit.mjs'

   test('the release kit is current', () => {
     assert.deepEqual(check(fileURLToPath(new URL('..', import.meta.url))), [])
   })
   ```

## Set trust (on your laptop)

`npm trust` needs npm 11.15.0 or later, your npm login and 2FA.

```bash
node scripts/release-kit/trust.mjs           # dry run: read the list
node scripts/release-kit/trust.mjs --yes     # set trust
```

The script skips each package whose latest version came through OIDC: trust is set on it. Use
`--all` to include them. The first call asks for 2FA. On the npm page, choose to skip 2FA for
the next 5 minutes. npm lets about 80 packages through one window, so the script waits 2 seconds
between calls. Use `--only a,b` to split a long list.

A package can have only one trusted publisher. When `npm trust github` fails because one is set,
see it with `npm trust list <package>`. Remove it with `npm trust revoke <package> --id <id>`.

For PyPI and RubyGems.org, the script prints the values to fill in on each site. A name that is
not published yet gets a pending publisher. The environment is `release`.

## Claim a new npm name

npm cannot set trust before a package exists. Before the version PR that adds the package
merges, run:

```bash
node scripts/release-kit/claim.mjs @scope/name           # dry run
node scripts/release-kit/claim.mjs @scope/name --yes
```

The script publishes a 0.0.0 stub from your laptop with 2FA, sets trust, deprecates the stub, and
sets "Require 2FA and disallow tokens". The tag release then publishes the first real version
through OIDC. A new PyPI project or gem needs no stub: add a pending publisher, then release.

## Lock down

After the release through OIDC, refuse each token publish on npm:

```bash
node scripts/release-kit/trust.mjs --lockdown          # dry run
node scripts/release-kit/trust.mjs --lockdown --yes    # npm access set mfa=publish <package>
```

Without `--all`, the script locks only the packages whose latest version came through OIDC.
After the lockdown, a token cannot rescue a broken release. Fix the workflow and push the tag
again: `publish.mjs` skips each version that is published.

On PyPI and RubyGems.org, revoke each API token with a scope for the packages. In GitHub, delete
each `NPM_TOKEN`, `PYPI_TOKEN` and `RUBYGEMS_API_KEY` secret, and the `npm-bootstrap`
environment.

## Audit

```bash
node scripts/release-kit/audit.mjs --check                 # in a repo
node ember-workbench/release-kit/audit.mjs --family ember-workbench/footer/family.json --local ~/dev
node ember-workbench/release-kit/audit.mjs --family ember-workbench/footer/family.json --github --secrets --json audit.json
```

## Change the kit

1. Change a file in this folder, and its test in `_tests/release-kit/`.
2. Run `npm run test:release-kit` in `_tests/`.
3. Push to `master`.
4. In each Workbench repo, run `node scripts/release-kit/release-kit.mjs --from <this folder or its raw URL>`,
   then commit. The check of each repo fails until the copy is current.

Do not rename `release.yml`. Each trusted publisher names the file, so a rename breaks each
one at the same time. The check refuses a repo with no `release.yml`.

## Add a tool

Add the tool to `../footer/family.json`, as for the footer. Copy the kit to the repo, write
`release-kit.json`, and claim each npm name. The audit with `--family` finds the new tool.
