# frozen_string_literal: true

Rails.application.routes.draw do
  mount Benchdog::Rails::Engine, at: "/benchdog"
  scope "/authz-contract", controller: "authz_contract" do
    get "me", action: :me
    get "invoices", action: :index
    get "invoices/:id", action: :show
    post "invoices/:id/approve", action: :approve
  end
end
