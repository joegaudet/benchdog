# frozen_string_literal: true

Rails.application.routes.draw do
  mount Benchdog::Rails::Engine, at: "/benchdog"
end
