#!/bin/sh
# The Ruby gate. `pnpm ruby:check` and CI both run this file.
set -eu
cd "$(dirname "$0")/../ruby/benchdog"
bundle exec rubocop
bundle exec steep check
bundle exec rspec
