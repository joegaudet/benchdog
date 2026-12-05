# frozen_string_literal: true

module Benchdog
  module Otel
    # A Rack middleware that gives the trace of the document request to the browser (FR-8,
    # DEC-6). It adds `Server-Timing: traceparent;desc="00-<trace>-<span>-01"` to each HTML
    # response, and the RUM core links the page load to that trace. Put it inside the
    # OpenTelemetry Rack middleware:
    #
    #   config.middleware.use Benchdog::Otel::ServerTiming
    class ServerTiming
      def initialize(app)
        @app = app
      end

      def call(env)
        status, headers, body = @app.call(env)
        span = OpenTelemetry::Trace.current_span.context
        add_entry(headers, span) if span.valid? && html?(headers)
        [status, headers, body]
      end

      private

      def html?(headers)
        key = header_key(headers, "content-type")
        key ? headers[key].to_s.start_with?("text/html") : false
      end

      def add_entry(headers, span)
        flags = span.trace_flags.sampled? ? "01" : "00"
        entry = %(traceparent;desc="00-#{span.hex_trace_id}-#{span.hex_span_id}-#{flags}")
        key = header_key(headers, "server-timing")
        if key
          headers[key] = "#{headers[key]}, #{entry}"
        else
          headers["server-timing"] = entry
        end
      end

      def header_key(headers, name) = headers.keys.find { |key| key.to_s.downcase == name }
    end
  end
end
