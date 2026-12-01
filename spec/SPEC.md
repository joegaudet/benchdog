# Benchdog specification

Spec version: 0

This file is the source of truth for flag data and flag evaluation. The TypeScript, Ruby and
Python cores must agree with it. Each core has a `SPEC_VERSION` constant, and a test checks it
against the version line above.

Phase 1 of `BENCHDOG_PLAN.md` writes this specification. Until then, it is a stub.

## Contents (Phase 1)

- Flag model: keys, value types, environments.
- Gates and rule order: boolean, actors, groups, percentage of actors, percentage of time,
  expressions, segments.
- Bucket function (Flipper compatible).
- Variants, prerequisites, schedules.
- Evaluation reasons (OpenFeature names).

## Files

- `schema/`: JSON schemas for flag data and the client payload.
- `vectors/`: shared test vectors. Every core must pass all of them.
