# frozen_string_literal: true

require "json"

module Benchdog
  module Otel
    # The code origin of spans and log records, and the error records of exceptions
    # (spec/OBSERVE.md section 11). The rules are in the core: Observe.in_app?, frame_list,
    # context_window, fingerprint and redact.
    module Code
      # The lib folders of the Benchdog gems. Their frames are never the code origin.
      SDK_DIRS = [__dir__.to_s, Observe.method(:in_app?).source_location&.first]
                 .compact.map { |file| "#{File.expand_path('..', file)}/" }.uniq.freeze
      # The most frames that a code origin capture reads.
      ORIGIN_DEPTH = 30
      # A backtrace line with no location object: "path:line:in 'label'".
      BACKTRACE_LINE = /\A(.+?):(\d+)(?::in [`'](.*)')?\z/

      module_function

      def sdk_frame?(file) = SDK_DIRS.any? { |dir| file.start_with?(dir) }

      # false for a frame of a library or of the Benchdog gems (section 11.2).
      def in_app?(file) = !sdk_frame?(file) && Observe.in_app?(file)

      # The file relative to the project root, or the file when it is outside the root.
      def relative(file, root) = file.start_with?(root) ? file.delete_prefix(root) : file

      def attributes(function, file, line)
        { "code.function.name" => function, "code.file.path" => file, "code.line.number" => line }
      end

      # The code attributes of the first frame in the app, or an empty hash.
      def origin(locations, root)
        location = locations.find { |l| in_app?(file_of(l)) }
        location ? attributes(location.label.to_s, relative(file_of(location), root), location.lineno) : {}
      end

      def file_of(location) = (location.absolute_path || location.path).to_s

      # The attributes of the error record of an exception (section 11.3, FR-14).
      def error_attributes(error, settings)
        type = error.class.name.to_s
        message = error.message.to_s
        frames = frames_of(error, settings)
        clean = Observe.redact({ "message" => message, "stack" => error.full_message(highlight: false) },
                               settings.rules)
        { "exception.type" => type,
          "exception.message" => clean.fetch("message", Observe::MASK),
          "exception.stacktrace" => clean.fetch("stack", Observe::MASK),
          "benchdog.fingerprint" => Observe.fingerprint({ "type" => type, "message" => message, "frames" => frames }),
          "benchdog.frames" => JSON.generate(Observe.frame_list(frames)) }
      end

      # The frames of an exception, innermost first, with the context lines of the first
      # in-app frames.
      def frames_of(error, settings)
        with_context = 0
        # @type var files: Hash[String, Array[String]]
        files = {}
        backtrace(error).first(Observe::MAX_FRAMES).map do |file, line, function|
          in_app = in_app?(file)
          # @type var frame: json_hash
          frame = { "function" => function, "file" => relative(file, settings.project_root), "line" => line,
                    "inApp" => in_app }
          wanted = in_app && settings.context_lines && with_context < Observe::CONTEXT_FRAMES
          context = wanted ? context_of(files, file, line, settings.rules) : nil
          if context
            frame["context"] = context
            with_context += 1
          end
          frame
        end
      end

      # [file, line, function] for each frame of the backtrace.
      def backtrace(error)
        locations = error.backtrace_locations
        return locations.map { |l| [file_of(l), l.lineno, l.label.to_s] } if locations

        (error.backtrace || []).filter_map do |text|
          match = BACKTRACE_LINE.match(text)
          match && [match[1].to_s, match[2].to_i, match[3].to_s]
        end
      end

      # The redacted context window of a line. The SDK reads the file from the disk (DEC-4).
      def context_of(files, file, line, rules)
        lines = files[file] ||= File.readlines(file, chomp: true, encoding: "UTF-8").map(&:scrub)
        window = Observe.context_window(lines, line)
        return nil unless window

        clean = window["lines"].map { |text| Observe.redact({ "line" => text }, rules).fetch("line", Observe::MASK) }
        window.merge("lines" => clean)
      rescue SystemCallError, IOError
        nil
      end
    end
  end
end
