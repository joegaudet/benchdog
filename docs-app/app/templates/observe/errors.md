# Errors

The server groups the error records into issues by their fingerprint. The RUM sets the
fingerprint (`benchdog.fingerprint`) from the type and the in-app frames of the error, as
`spec/OBSERVE.md` section 6 says, so the same bug in two releases is one issue.

## Issues and states

The Issues page lists the issues of the last 14 days. An issue is open, resolved, ignored or
regressed.

- Resolve an issue with the release that has the fix. Errors from an older release do not make
  it regress, because the old release can still run for some time.
- A resolved issue regresses when its error comes back from the fix release or a newer one.
- Each change of a state needs a reason and writes an audit entry.

The issue page shows the last 10 events. Each event has its stack, its breadcrumbs, the spans and
the logs of its trace, and a link to its replay.

## Source maps

Upload the source maps of each release from CI. The server then shows the original files, lines
and names in the stack.

```bash
npx benchdog sourcemaps upload --api https://app.example.com/benchdog/api --env production \
  --release "$GIT_SHA" --dir dist --prefix assets/ --token "$TOKEN"
```

The file of each map is `--prefix` and its path under `--dir`, with no `.map`. A frame uses the
map of the file that its URL path ends with. The Releases page lists the maps, and has a form to
upload one.

## Code links of a release

Set the repository and the commit of each service in a release from CI. Then a stack frame, a
span and a log line of the release link to their line of code at that commit.

```bash
npx benchdog releases set "$RELEASE" --api https://app.example.com/benchdog/api --env production \
  --service shop-api --path-map /app/=api/ --reason "CI build $BUILD" --token "$TOKEN"
```

With no `--repo` or `--commit`, the command reads `git remote get-url origin` and
`git rev-parse HEAD`. It changes an SSH remote into its https URL. A path map changes a path of the
server into a path of the repository: `--path-map /app/=api/` changes `/app/app/models/order.rb`
into `api/app/models/order.rb`. Give one `--path-map` for each map.

The command prints one line:

```text
shop-api 1.2 → https://github.com/alder/shop @ 3f9a2c1 (1 path map)
```

GitHub, GitLab and Bitbucket get line links. To allow another host, give the admin API
`codeHosts`, for example `{ 'git.example.com': 'gitlab' }`. A URL of another host shows as text.
Benchdog never reads the repository. An editor can also set the code links on the Releases page.
Each change goes in the audit log as `observe.release`.
