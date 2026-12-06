# From Flipper

Benchdog uses Flipper's bucket function (`crc32(key + id) % 100000`) and Flipper's expression
format. A 25% rollout in Flipper gives the flag to the same actors in Benchdog. The Flipper actor
id (`flipper_id`) is the Benchdog actor id.

| Flipper              | Benchdog             |
| -------------------- | -------------------- |
| Boolean gate         | `boolean`            |
| Actor gate           | `actors`             |
| Group gate           | `groups`             |
| Expression gate      | `expression`         |
| Percentage of actors | `percentageOfActors` |
| Percentage of time   | `percentageOfTime`   |

The real Flipper gem checks the shared test vectors, so the two give the same answers.

The `benchdog-flipper` gem gives three ways to use Benchdog with Flipper. Each one works alone.

| You want to                                      | Use                  |
| ------------------------------------------------ | -------------------- |
| Keep the flags in Flipper, and use the dashboard | The Flipper store    |
| Move the flags from Flipper to Benchdog one time | The importer         |
| Keep your Flipper clients, with a Benchdog store | The Flipper HTTP API |

```ruby
# Gemfile
gem "benchdog"
gem "benchdog-rails"
gem "benchdog-flipper"
```

## The Flipper store

The store reads and writes the flags through a Flipper adapter. The
[Rails](/servers/rails.md) engine and the dashboard then work on your Flipper data.

```ruby
Benchdog::Rails.configure do |config|
  config.store = Benchdog::Flipper::Store.new(Flipper.adapter, environment: "production")
  config.environments = [{ name: "production" }]
  config.environment = "production"
  # ...
end
```

Flipper keeps only the gates. Thus the store has these capabilities: `boolean`, `actors`,
`groups`, `percentageOfActors`, `percentageOfTime`, `expressions` and `write`. A write that needs
more fails with the code `CAPABILITY_MISSING` (status `422`). Variants, rules, prerequisites,
schedules, segments, the kill switch, tags, owners and a second environment need more.

Flipper has no audit log. Thus the store keeps the Benchdog audit entries in a side store, the
`audit:` option. The default, `Benchdog::Flipper::MemoryAuditLog`, is in memory only.

## The importer

The importer copies each Flipper feature into a Benchdog store one time. Each gate goes to the
Benchdog gate in the table above. Each flag gets an audit entry with the source `external`.

```ruby
Benchdog::Flipper.import(Flipper.instance, store: Benchdog::Rails::ActiveRecordStore.new,
                                           environment: "production")
```

The bucket function is the same, so each percentage rollout keeps the same actors after the
import.

## The Flipper HTTP API

`Benchdog::Flipper::Api` serves the Flipper HTTP API on a Benchdog store. Thus an app that uses
`Flipper::Adapters::Http` can keep its code and read its flags from Benchdog. Mount one app for
each environment.

The app has no authentication. Before you mount it, put it behind a check of your own, for
example a shared token:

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
# In the app that uses Flipper
Flipper.configure do |config|
  config.adapter do
    Flipper::Adapters::Http.new(
      url: "https://app.example.com/flipper/api",
      headers: { "Benchdog-Token" => ENV.fetch("FLIPPER_API_TOKEN") },
    )
  end
end
```

The app serves the features list, one feature, add, remove, clear, and enable and disable for
each gate. Each write makes a Benchdog audit entry with the actor `flipper-api`.

Flipper cannot show variants, rules, prerequisites, a schedule, segments or the kill switch. A
Benchdog flag with one of these is not in the features list. A Flipper client sees the flag as off.
A read or a write of that flag gives `422` with the code `100`. Thus a Flipper client never gets
wrong data.

## Not yet

- The Flipper backend and HTTP API for the Node and Django hosts.
- An audit side store in the database for the Flipper store.
- A mark on changes that a Flipper app made outside Benchdog.
