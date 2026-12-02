# frozen_string_literal: true

module Benchdog
  # Keeps a snapshot of one environment and evaluates from it, with no I/O.
  #
  #   benchdog = Benchdog::Client.new(store: store, environment: "production")
  #   benchdog.enabled?("new-checkout", { "id" => "user:42" })
  class Client
    attr_reader :snapshot

    # `groups`: name => callable on the actor hash.
    def initialize(store:, environment:, groups: {})
      @store = store
      @environment = environment
      @groups = groups
      refresh
    end

    # Loads the flag set again.
    def refresh
      @snapshot = @store.load(@environment)
      nil
    end

    # The full result (SPEC section 5.2).
    def details(key, actor = nil, default = nil, context = {})
      Benchdog.evaluate(@snapshot, key, actor ? context.merge("actor" => actor) : context, default, groups: @groups)
    end

    # Is a boolean flag on for the actor?
    def enabled?(key, actor = nil, context = {}) = details(key, actor, false, context).value == true

    # The value of a flag, or `default` on an error.
    def value(key, actor, default, context = {}) = details(key, actor, default, context).value
  end
end
