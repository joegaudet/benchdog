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
