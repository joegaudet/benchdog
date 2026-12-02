# Rails

The `benchdog-rails` gem keeps the flags in your database with ActiveRecord. A Rails engine
serves the admin API and the dashboard, and a controller concern gives the actor of each request
to Benchdog. The engine passes the same HTTP contract as the Node hosts.

## Install

The gems are not on RubyGems yet. Until the first Ruby release, use them from a checkout of the
Benchdog repository (`ruby/benchdog` and `ruby/benchdog-rails`), for example with `path:` in the
Gemfile.

```ruby
# Gemfile
gem "benchdog"
gem "benchdog-rails"
```

```bash
bin/rails generate benchdog:install
bin/rails db:migrate
```

The generator writes one migration for the flag table and the audit table.

## Configure

```ruby
# config/initializers/benchdog.rb
Benchdog::Rails.configure do |config|
  config.store = Benchdog::Rails::ActiveRecordStore.new
  config.environments = [
    { name: "staging", promotes_to: "production" },
    { name: "production", protected: true },
  ]
  config.environment = ENV.fetch("BENCHDOG_ENVIRONMENT", "staging")
  config.authenticate = lambda { |env|
    user = env["warden"]&.user
    user && { "id" => user.id.to_s, "name" => user.name }
  }
  config.role_for = ->(user, _environment) { User.find(user["id"]).admin? ? "admin" : "viewer" }
  config.groups = { "staff" => ->(actor) { actor["id"].start_with?("staff:") } }
  config.dashboard_dir = Rails.root.join("node_modules/@benchdog-ts/dashboard/dist")
end
```

The options are the options of the [Express](/servers/express.md) host, in snake case:
`actor_for`, `cron_secret`, `references` and `audience` are also available. `authenticate` and
`actor_for` get the Rack env. `config.environment` is the environment of the app's own client.
It must be one of `config.environments`. The default is `Rails.env`, so set it when your
environment names are not the Rails environment names. A protected environment needs an approval for a change.

`dashboard_dir` is the `dist/` folder of the npm package `@benchdog-ts/dashboard`. The gem does
not include the dashboard files yet.

## Routes

```ruby
# config/routes.rb
mount Benchdog::Rails::Engine, at: "/benchdog"
```

The dashboard is at `/benchdog/`, and the admin API is at `/benchdog/api`.

## Flags in a controller and a view

```ruby
class ApplicationController < ActionController::Base
  include Benchdog::Rails::Controller

  private

  # Optional. The default actor is "user:<id>" of current_user.
  def benchdog_actor = current_account && { "id" => "account:#{current_account.id}" }
end
```

```erb
<% if benchdog_enabled?("new-checkout") %>...<% end %>
<%= benchdog_value("theme", "light") %>
<%= benchdog_payload_tag %>
```

Each request loads one snapshot, at the first use. Evaluation does no I/O.
`benchdog_payload_tag` writes the flags with the `client` tag for the actor, for
`readPayload()` of the [browser client](/front-ends/browser-client.md) and the
[Ember addon](/front-ends/ember.md).

## Without Rails

The `benchdog` gem has the store, the client and the admin API with no Rails dependency.
`Benchdog::AdminApi.new(...)` is a Rack app, and `Benchdog::Client.new(store:, environment:)`
evaluates flags. `Benchdog::MemoryStore` keeps the flags in memory, for tests.

## Flipper

To keep the flags in Flipper, to copy them from Flipper, or to serve Flipper clients, see
[From Flipper](/more/from-flipper.md).

## Limits

- The approvals and the change feed of the dashboard stream are in the memory of each process.
  With more than one process, a pending approval shows only in the process that made it.
- The usage counts on the flag page are not recorded yet.
- There is no ActiveJob worker for schedules yet. The evaluator applies due steps at read time.
