#!/bin/sh
# Copies the dashboard build into the Rails gem and the Django package, so each one serves the
# dashboard with no npm install. The release runs this before it builds the gems and the wheels.
set -eu
cd "$(dirname "$0")/.."
pnpm --filter "benchdog-dashboard..." build
for dir in ruby/benchdog-rails/dashboard python/benchdog-django/src/benchdog_django/dashboard; do
  rm -rf "$dir"
  cp -R packages/dashboard/dist "$dir"
done
