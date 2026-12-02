# frozen_string_literal: true

require "erb"
require "json"

module Benchdog
  module Rails
    # View helpers. Benchdog::Rails::Controller adds them to the views of its controllers.
    module Helper
      # The client payload of the request's actor, for `readPayload()` of @benchdog-ts/client.
      def benchdog_payload_tag
        actor = benchdog_actor
        payload = Benchdog.client_payload(benchdog.snapshot, actor ? { "actor" => actor } : {},
                                          groups: Benchdog::Rails.config.groups.to_h)
        json = ERB::Util.json_escape(JSON.generate(payload)).html_safe
        tag.script(json, type: "application/json", id: "benchdog-payload")
      end
    end
  end
end
