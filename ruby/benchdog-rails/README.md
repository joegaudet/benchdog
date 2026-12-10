# benchdog-rails

[Benchdog](https://ember-workbench.dev/benchdog/) for Rails 7.1 and later. The gem has:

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
- The gem includes the dashboard. `config.dashboard_dir` serves another build.

## Checks

```bash
bundle install
bundle exec rubocop
bundle exec steep check
bundle exec rspec
```

## Authz

Add `benchdog-authz` to your Gemfile, then `require "benchdog/rails/authz"` in an initializer. A
flag-only app loads none of this.

```ruby
Benchdog::Rails::Authz.configure do |config|
  config.authz = Benchdog::Authz.create(engine: ..., grants: ...)
  config.principal = ->(controller) do
    Benchdog::Rails::Authz::Readers.devise(controller.current_user, roles: ->(user) { user.roles })
  end
end

class InvoicesController < ApplicationController
  include Benchdog::Rails::Authorization

  def show
    invoice = Invoice.find(params[:id])
    authorize!("read", { "kind" => "invoice", "id" => invoice.id.to_s, "attributes" => { "ownerId" => invoice.owner_id } })
  end

  def index
    @invoices = Benchdog::Rails::Authz.where(Invoice.all, authz_plan("read", "invoice"),
                                             { "resource.id" => "id", "resource.attributes.ownerId" => "owner_id" })
  end
end
```

- `authorize!` answers 401 with no principal and 403 when the decision does not allow, with the
  same JSON body as the other Benchdog hosts. `can?` is also a view helper.
- `Benchdog::Rails::Authz.where(relation, plan, fields)` filters a relation with the plan, and
  keeps the null rules of SPEC 11.3 in SQL.
- Readers: `Readers.omniauth(request.env["omniauth.auth"])` (claims for
  `Benchdog::Authz::Claims.map`), `Readers.devise(user, roles:)` and `Readers.rodauth(rodauth, roles:)`.
- ActiveJob: `include Benchdog::Rails::Authz::JobPrincipal` in `ApplicationJob`. A job keeps the
  principal of the request, and runs with it in `Benchdog::Rails::Authz::Current.principal`.
