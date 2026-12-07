# benchdog (Ruby)

The Ruby core of [Benchdog](https://ember-workbench.dev/benchdog/), feature flags for Ember, Rails,
Django and Node. The gem has no Rails dependency. It has:

- The evaluator, which passes the shared vectors in `spec/vectors/`.
- The store interface and `Benchdog::MemoryStore`.
- `Benchdog::Client`, which evaluates from a snapshot of one environment, with no I/O.
- `Benchdog::AdminApi`, the admin and client API of the dashboard, as a plain Rack app.

For Rails, use the `benchdog-rails` gem. For Flipper data, use `benchdog-flipper`.

## The client

```ruby
store = Benchdog::MemoryStore.new
benchdog = Benchdog::Client.new(store: store, environment: "production",
                                groups: { "staff" => ->(actor) { actor["id"].start_with?("staff:") } })
benchdog.enabled?("new-checkout", { "id" => "user:42" })
benchdog.value("page-size", { "id" => "user:42" }, 20)
benchdog.refresh # Loads the flag set again.
```

## The admin API

```ruby
# config.ru
require "benchdog"

api = Benchdog::AdminApi.new(
  store: store,
  environments: [{ name: "development", promotes_to: "production" }, { name: "production", protected: true }],
  authenticate: ->(env) { env["warden"]&.user&.then { |u| { "id" => u.id.to_s, "name" => u.name } } },
  role_for: ->(user, environment) { "admin" }
)
map("/benchdog/api") { run api }
```

The other options are `actor_for`, `groups`, `audience`, `cron_secret` and `references`. The
comment on `Benchdog::AdminApi` tells what each one does.

## Your own store

A store has `capabilities`, `load`, `version`, `write` and `audit_log`. The shared examples test a
store against the contract:

```ruby
require "benchdog/spec/store_examples"

RSpec.describe MyStore do
  it_behaves_like "a Benchdog store", Benchdog::CAPABILITIES do
    let(:store) { MyStore.new }
  end
end
```

## Checks

```bash
bundle install
bundle exec rubocop
bundle exec steep check
bundle exec rspec
```

`pnpm ruby:check` at the repo root runs these checks for each gem. It also runs the admin API
contract (`packages/api-tests`) against the Rack app.
