# frozen_string_literal: true

module Benchdog
  module Otel
    # The code origin and the error records of Rails controller actions. `configure` installs it
    # when ActiveSupport is loaded. It sets the attributes on the server span of the OpenTelemetry
    # Rack instrumentation, as the ActionPack instrumentation does.
    module Controllers
      module_function

      def install
        return if @installed

        @installed = true
        notifications = ::ActiveSupport::Notifications
        notifications.subscribe("start_processing.action_controller") { |*, payload| started(payload) }
        notifications.subscribe("process_action.action_controller") { |*, payload| processed(payload) }
      end

      # Puts the action method on the server span (FR-12).
      def started(payload)
        return unless Otel.settings.code_origin

        origin = action_origin(payload[:controller].to_s, payload[:action].to_s)
        server_span.add_attributes(origin) unless origin.empty?
      end

      # Writes the error record of an exception of the action (FR-14). The ActionPack
      # instrumentation records the exception on the span.
      def processed(payload)
        error = payload[:exception_object]
        Otel.write_error_record(error, server_span) if error.is_a?(Exception)
      end

      # The code attributes of the method of an action. An action with no method (a template
      # only) has none.
      def action_origin(controller, action)
        file, line = Object.const_get(controller).instance_method(action.to_sym).source_location
        return {} unless file && line

        Code.attributes("#{controller}##{action}", Code.relative(file, Otel.settings.project_root), line)
      rescue NameError
        {}
      end

      def server_span
        return OpenTelemetry::Instrumentation::Rack.current_span if defined?(OpenTelemetry::Instrumentation::Rack)

        OpenTelemetry::Trace.current_span
      end
    end
  end
end
