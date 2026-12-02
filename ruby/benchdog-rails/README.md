# benchdog-rails

[Benchdog](https://joegaudet.com/benchdog/) for Rails 7.1 and later. The gem has:

- `Benchdog::Rails::ActiveRecordStore`: the flags and the audit log in two tables.
- `Benchdog::Rails::Engine`: the dashboard and the admin API at one mount path.
- `Benchdog::Rails::Controller`: a concern that gives the actor of the request to Benchdog.
- `benchdog_payload_tag`: a view helper for the browser client.
- `rails generate benchdog:install`: the migration for the two tables.

## Install

```ruby
# Gemfile
gem "benchdog"
gem "benchdog-rails"
```

```bash
bin/rails generate benchdog:install
bin/rails db:migrate
```

## Configure

```ruby
# config/initializers/benchdog.rb
Benchdog::Rails.configure do |config|
  config.store = Benchdog::Rails::ActiveRecordStore.new
  config.environments = [{ name: "staging", promotes_to: "production" }, { name: "production", protected: true }]
  config.environment = ENV.fetch("BENCHDOG_ENVIRONMENT", "staging") # one of the environments; default: Rails.env
  config.authenticate = lambda { |env|
    user = env["warden"]&.user
    user && { "id" => user.id.to_s, "name" => user.name }
  }
  config.role_for = ->(user, _environment) { User.find(user["id"]).admin? ? "admin" : "viewer" }
  config.groups = { "staff" => ->(actor) { actor["id"].start_with?("staff:") } }
  # The dist/ directory of the @benchdog-ts/dashboard npm package.
  config.dashboard_dir = Rails.root.join("node_modules/@benchdog-ts/dashboard/dist")
end
```

The other options are `actor_for`, `cron_secret`, `references` and `audience`, the same as the
Express host. `config.environment` is the environment of the app's own client (default:
`Rails.env`).

```ruby
# config/routes.rb
mount Benchdog::Rails::Engine, at: "/benchdog"
```

The dashboard is at `/benchdog/`, and the admin API is at `/benchdog/api`.

## Use

```ruby
class ApplicationController < ActionController::Base
  include Benchdog::Rails::Controller

  private

  # Optional. The default is "user:<id>" of current_user.
  def benchdog_actor = current_account && { "id" => "account:#{current_account.id}" }
end
```

```erb
<% if benchdog_enabled?("new-checkout") %>...<% end %>
<%= benchdog_payload_tag %>
```

`benchdog_payload_tag` writes the flags with the `client` tag for the actor, for `readPayload()` of
`@benchdog-ts/client`. Each request loads one snapshot, on the first use.

## Limits

- The approvals and the change feed of `GET /stream` are in the memory of each process.
- The dashboard is not in the gem yet. Set `config.dashboard_dir`.

## Checks

```bash
bundle install
bundle exec rubocop
bundle exec steep check
bundle exec rspec
```
