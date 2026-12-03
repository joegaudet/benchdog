---
title: Observe/Introduction
order: 0
---

# Benchdog dashboard stories

Each new part of the Benchdog Observe dashboard has a story here. The stories use values in
memory and send no request.

- **Redaction rules**: the rows of the privacy form. Each row is a rule: an id, a matcher (keys,
  detectors or a pattern), its text, and an action.
- **Event summary**: the counts of the events page, and the events that the ingest rejected.

Each story names a harness from `tests/harnesses`. Its play function drives the part through
that harness, and the same story runs as a test.
