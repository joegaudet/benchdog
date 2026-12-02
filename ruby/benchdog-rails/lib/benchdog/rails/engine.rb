# frozen_string_literal: true

require "rails/engine"
require "rack/files"

module Benchdog
  module Rails
    # Serves the built dashboard from `config.dashboard_dir`, or else from the copy in the gem.
    class Dashboard
      # `scripts/bundle-dashboard.sh` copies the dashboard build here before `gem build`.
      BUNDLED = File.expand_path("../../../dashboard", __dir__)

      def call(env)
        dir = Benchdog::Rails.config.dashboard_dir || (BUNDLED if Dir.exist?(BUNDLED))
        return [404, { "content-type" => "text/plain" }, ["Set Benchdog::Rails.config.dashboard_dir"]] unless dir

        # The dashboard calls "api/" next to its page, so the mount path needs its slash.
        path = env["ORIGINAL_FULLPATH"].to_s.split("?").first.to_s
        root = env["PATH_INFO"].to_s.delete_prefix("/").empty?
        return [301, { "location" => "#{path}/" }, []] if root && !path.end_with?("/")

        Rack::Files.new(dir.to_s).call(env.merge("PATH_INFO" => root ? "/index.html" : env["PATH_INFO"]))
      end
    end

    # Mount it in config/routes.rb: `mount Benchdog::Rails::Engine, at: "/benchdog"`. The
    # dashboard is at /benchdog/, and the admin API is at /benchdog/api.
    class Engine < ::Rails::Engine
      engine_name "benchdog"
    end
  end
end
