# frozen_string_literal: true

require "active_support/concern"

module Benchdog
  module Rails
    # A controller concern. Each request gets one snapshot of the flags, on first use:
    #
    #   class ApplicationController < ActionController::Base
    #     include Benchdog::Rails::Controller
    #   end
    #
    #   benchdog_enabled?("new-checkout") # In a controller or a view.
    module Controller
      extend ActiveSupport::Concern

      included do
        helper Helper
        helper_method :benchdog, :benchdog_actor, :benchdog_enabled?, :benchdog_value
      end

      private

      def benchdog = @benchdog ||= Benchdog::Rails.client

      # The actor of the request: "user:<id>" of `current_user`, or nil. Override it for another actor.
      def benchdog_actor
        user = respond_to?(:current_user, true) ? send(:current_user) : nil
        user && { "id" => "user:#{user.id}" }
      end

      def benchdog_enabled?(key) = benchdog.enabled?(key, benchdog_actor)

      def benchdog_value(key, default) = benchdog.value(key, benchdog_actor, default)
    end
  end
end
