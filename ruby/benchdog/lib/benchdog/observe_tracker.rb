# frozen_string_literal: true

module Benchdog
  module Observe
    # track() for a backend: it checks the event against the schema, redacts the properties,
    # makes the event record (OBSERVE.md section 8) and gives it to send.
    class Tracker
      def initialize(send:, schema: nil, rules: nil, identity: nil, clock: nil)
        @send = send
        @schema = schema
        @rules = rules
        @identity = identity
        @clock = clock || -> { Time.now.utc }
        @rejects = Hash.new(0)
      end

      # Returns :sent, or :rejected when the event does not match the schema.
      def track(name, properties = {})
        return :rejected if reject?(name, properties)

        rules = @rules
        clean = rules ? Observe.redact(properties, rules) : properties
        @send.call(Observe.event_record(event(name, clean)))
        :sent
      end

      # Sends an event of a class that `benchdog events codegen` wrote.
      def track_event(event) = track(event.class::EVENT_NAME, event.properties)

      private

      def reject?(name, properties)
        schema = @schema
        return false unless schema

        result = Observe.validate_event(schema, name, properties)
        return false if result["valid"]

        first = result.fetch("errors").first
        @rejects["#{name} #{first['code']} #{first['path']}"] += 1
        true
      end

      def event(name, properties)
        identity = @identity&.call || {}
        { "name" => name, "properties" => properties, "time" => @clock.call.utc.iso8601(3),
          "actor" => identity["actor"], "anonymousId" => identity["anonymousId"], "session" => identity["session"] }
      end

      public

      # The count of rejected events, by "<name> <code> <path>" of the first error.
      def rejects = @rejects.to_h
    end
  end
end
