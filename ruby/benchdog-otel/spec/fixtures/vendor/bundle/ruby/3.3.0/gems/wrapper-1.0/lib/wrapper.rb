# frozen_string_literal: true

# A library that calls Benchdog::Otel.traced for the app. Its path has /vendor/bundle/, so its
# frames are library frames.
module Wrapper
  def self.around(name, &) = Benchdog::Otel.traced(name, &)
end
