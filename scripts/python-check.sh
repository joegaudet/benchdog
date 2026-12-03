#!/bin/sh
# The Python gate. `pnpm python:check` and CI both run this file. The last step runs the HTTP
# contract (Vitest) against the Python hosts, so it needs `pnpm install` first.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
for package in benchdog benchdog-django benchdog-authz; do
  cd "$root/python/$package"
  uv run ruff check
  uv run ruff format --check
  uv run mypy
  uv run pytest
done
pnpm --dir "$root/test-apps/django" test
