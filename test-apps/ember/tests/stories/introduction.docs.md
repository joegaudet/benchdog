---
title: Benchdog/Introduction
order: 0
---

# Benchdog stories

Each Benchdog Ember component has a story here. Select a story in the sidebar. The stories use
values in memory and send no request.

- **Flag**: `<Flag>` shows its block when a boolean flag is on, and its `<:off>` block when the
  flag is off. Switch the flag in the toolbar below it.
- **Toolbar**: `<BenchdogToolbar>` lists the flags and sets local overrides.

Each story names a harness from `@benchdog-ts/ember/test-support`. Its play function drives the
component through that harness, and the same story runs as a test.

The [guide](https://joegaudet.com/benchdog/guide/) shows how to install and use each package.
