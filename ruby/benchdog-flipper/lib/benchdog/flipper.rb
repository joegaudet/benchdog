# frozen_string_literal: true

require "benchdog"
require "flipper"
require_relative "flipper/mapping"
require_relative "flipper/store"
require_relative "flipper/api"

module Benchdog
  # Benchdog on Flipper data. Inside this module, `::Flipper` is the Flipper gem.
  module Flipper
    IMPORT_ACTOR = { "id" => "benchdog:import", "name" => "Flipper import" }.freeze

    # Copies each feature of a Flipper instance into a Benchdog store, one time. Each flag gets an
    # audit entry with the source "external". Returns the flag keys.
    def self.import(flipper, store:, environment:, actor: IMPORT_ACTOR)
      values = flipper.adapter.get_all
      values.keys.sort.each do |key|
        flag = Mapping.flag(key, ::Flipper::GateValues.new(values[key]))
        store.write(environment, { "kind" => "putFlag", "flag" => flag },
                    { "actor" => actor, "source" => "external", "reason" => "Import from Flipper" })
      end
    end
  end
end
