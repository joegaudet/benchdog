#!/bin/sh
# Copies the dashboard build into the Rails gem and the Django and FastAPI packages, so each one
# serves the dashboard with no npm install. The release runs this before it builds the gems and
# the wheels.
set -eu
cd "$(dirname "$0")/.."
# The root build skips the cycle between core and its test helpers; a filter with "..." does not.
pnpm build
pnpm --filter benchdog-dashboard build
for dir in ruby/benchdog-rails/dashboard python/benchdog-django/src/benchdog_django/dashboard \
  python/benchdog-fastapi/src/benchdog_fastapi/dashboard; do
  rm -rf "$dir"
  cp -R packages/dashboard/dist "$dir"
done
