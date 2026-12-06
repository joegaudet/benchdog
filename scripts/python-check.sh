#!/bin/sh
# The Python gate. `pnpm python:check` and CI both run this file. The last step runs the HTTP
# contracts (Vitest: the admin API and the authz hosts) against the Python hosts, so it needs
# `pnpm install` and `pnpm build` first.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
for package in benchdog benchdog-authz benchdog-django benchdog-fastapi benchdog-flask benchdog-celery benchdog-otel; do
  cd "$root/python/$package"
  # Each extra too, so that the optional modules are checked (for example benchdog-fastapi[jsonapi]).
  uv sync --all-extras
  uv run ruff check
  uv run ruff format --check
  uv run mypy
  uv run pytest
done
pnpm --dir "$root/test-apps/django" test
