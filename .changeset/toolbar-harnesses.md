---
'@benchdog-ts/ember': minor
---

Add `ToolbarHarness` and `ToolbarFlagHarness` to `@benchdog-ts/ember/test-support`. They are
Harnessed harnesses for `<BenchdogToolbar>`: they read the flags and their values, switch a
boolean flag and clear the overrides. Each row of the toolbar now has an `aria-label` with the
key of its flag.
