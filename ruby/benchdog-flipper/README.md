# benchdog-flipper

[Benchdog](https://joegaudet.com/benchdog/) on [Flipper](https://www.flippercloud.io/) data. The
gem has:

- `Benchdog::Flipper::Store`: a Benchdog store that reads and writes through a Flipper adapter.
- `Benchdog::Flipper.import`: a one-time copy of Flipper features into a Benchdog store.

Benchdog uses Flipper's bucket function, so a percentage of actors gives the same actors in
Flipper and in Benchdog. The Flipper actor id (`flipper_id`) is the Benchdog actor id.

## The Flipper store

```ruby
store = Benchdog::Flipper::Store.new(Flipper.adapter, environment: "production")

Benchdog::Rails.configure do |config|
  config.store = store
  config.environments = [{ name: "production" }]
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

## Checks

```bash
bundle install
bundle exec rubocop
bundle exec steep check
bundle exec rspec
```
