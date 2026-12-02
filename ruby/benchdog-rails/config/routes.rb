# frozen_string_literal: true

Benchdog::Rails::Engine.routes.draw do
  mount ->(env) { Benchdog::Rails.admin_api.call(env) }, at: "/api"
  mount Benchdog::Rails::Dashboard.new, at: "/"
end
