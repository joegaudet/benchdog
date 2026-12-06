# Rails quick start

Add `benchdog-authz` to your Gemfile. Then `require "benchdog/rails/authz"` in an initializer.
A flag-only app loads none of it.

```ruby
# config/initializers/benchdog_authz.rb
require "benchdog/rails/authz"

Rails.application.config.after_initialize do
  Benchdog::Rails::Authz.configure do |config|
    config.authz = Benchdog::Authz.create(engine: Benchdog::Authz::MemoryEngine.new(POLICY),
                                          grants: Benchdog::Authz::MemoryGrantStore.new)
    config.principal = lambda do |controller|
      Benchdog::Rails::Authz::Readers.devise(controller.current_user, roles: ->(user) { user.roles })
    end
  end
end
```

## Controllers

```ruby
class InvoicesController < ApplicationController
  include Benchdog::Rails::Authz::Authorization

  def show
    invoice = Invoice.find(params[:id])
    authorize! "read", { "kind" => "invoice", "id" => invoice.id.to_s, "attributes" => {} }
    render json: invoice
  end

  def index
    plan = authz_plan("read", "invoice")
    fields = { "resource.id" => :id, "resource.attributes.ownerId" => :owner_id }
    render json: Benchdog::Rails::Authz.where(Invoice.all, plan, fields)
  end
end
```

`authorize!` gives 401 with no principal and 403 when the decision does not allow, with the same
body as the other hosts. `can?` gives true or false.

## Readers

`Readers.omniauth`, `Readers.devise` and `Readers.rodauth` make a principal from the user of the
auth library.

## Jobs

- ActiveJob: `JobPrincipal` puts the principal in the job, and the job runs as it.
- Sidekiq: the `benchdog-sidekiq` gem has a client middleware and a server middleware.

## Engines

`Benchdog::Authz::Engines::Opa`, `Cerbos`, `OpenFga` and `Casbin`. The first three use plain HTTP.
Casbin needs `casbin-ruby` in your Gemfile.
