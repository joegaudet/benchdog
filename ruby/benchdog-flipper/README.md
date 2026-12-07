# benchdog-flipper

[Benchdog](https://ember-workbench.dev/benchdog/) on [Flipper](https://www.flippercloud.io/) data. The
gem has:

- `Benchdog::Flipper::Store`: a Benchdog store that reads and writes through a Flipper adapter.
- `Benchdog::Flipper.import`: a one-time copy of Flipper features into a Benchdog store.
- `Benchdog::Flipper::Api`: the Flipper HTTP API on a Benchdog store, for Flipper clients.

Benchdog uses Flipper's bucket function, so a percentage of actors gives the same actors in
Flipper and in Benchdog. The Flipper actor id (`flipper_id`) is the Benchdog actor id.

## The Flipper store

```ruby
store = Benchdog::Flipper::Store.new(Flipper.adapter, environment: "production")

Benchdog::Rails.configure do |config|
  config.store = store
  config.environments = [{ name: "production" }]
  config.environment = "production"
  # ...
end
```

Flipper keeps only the gates. The store has these capabilities: `boolean`, `actors`, `groups`,
`percentageOfActors`, `percentageOfTime`, `expressions` and `write`. A write that needs more
(variants, rules, prerequisites, schedules, segments, the kill switch, tags, an owner, or a second
environment) fails with `Benchdog::CapabilityMissing`. The admin API gives it as `422` with the
code `CAPABILITY_MISSING`.

Flipper has no audit log, so the store keeps the Benchdog audit entries in a side store: the
`audit:` option. The default, `Benchdog::Flipper::MemoryAuditLog`, is in memory. A side store has
`audit_log(environment)` and `append(environment, entry)`.

## The importer

```ruby
Benchdog::Flipper.import(Flipper.instance, store: Benchdog::Rails::ActiveRecordStore.new,
                                           environment: "production")
```

Each gate goes to the gate with the same function: boolean to `boolean`, actors to `actors`,
groups to `groups`, expression to `expression`, percentage of actors to `percentageOfActors`, and
percentage of time to `percentageOfTime`. Each flag gets an audit entry with the source `external`.

## The Flipper HTTP API

A Flipper client (`Flipper::Adapters::Http`) can use a Benchdog store as its server. Mount one app
for each environment. The app has no authentication. A Flipper client is a server and has no
session, so put the app behind a token check of your own:

```ruby
# config/routes.rb
flipper_token = lambda { |request|
  ActiveSupport::SecurityUtils.secure_compare(
    request.headers["Benchdog-Token"].to_s, ENV.fetch("FLIPPER_API_TOKEN")
  )
}
constraints(flipper_token) do
  mount Benchdog::Flipper::Api.new(store: Benchdog::Rails::ActiveRecordStore.new,
                                   environment: "production"), at: "/flipper/api"
end
```

```ruby
# In the Flipper client app
Flipper.configure do |config|
  config.adapter do
    Flipper::Adapters::Http.new(url: "https://app.example.com/flipper/api",
                                headers: { "Benchdog-Token" => ENV.fetch("FLIPPER_API_TOKEN") })
  end
end
```

The app serves the features list, one feature, add, remove, clear, and enable and disable for each
gate. Each write makes a Benchdog audit entry with the actor `flipper-api`.

A Benchdog flag that Flipper cannot show (variants, rules, prerequisites, a schedule, segments or
the kill switch) is not in the features list. A read or a write of that flag gives `422` with the
code `100`, so a Flipper client never gets wrong data. Tags and the owner do not change an
evaluation, so a flag with them shows, and a write keeps them.

## Checks

```bash
bundle install
bundle exec rubocop
bundle exec steep check
bundle exec rspec
```
