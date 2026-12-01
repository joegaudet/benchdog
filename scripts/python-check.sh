#!/bin/sh
# The Python gate. `pnpm python:check` and CI both run this file.
set -eu
cd "$(dirname "$0")/../python/benchdog"
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
