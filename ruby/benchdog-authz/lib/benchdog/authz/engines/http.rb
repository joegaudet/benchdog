# frozen_string_literal: true

require "json"
require "net/http"
require "uri"

module Benchdog
  module Authz
    # A small JSON client over net/http, for the engines that have an HTTP API (Cerbos, OPA and
    # OpenFGA). It adds no gem.
    class HttpClient
      def initialize(url, name, headers = {})
        @base = url.delete_suffix("/")
        @name = name
        @headers = { "content-type" => "application/json" }.merge(headers)
      end

      # Sends a request and gives the response. It does not read the status.
      def send_request(method, path, body, headers = {})
        uri = URI.parse("#{@base}#{path}")
        raise ArgumentError, "#{@name}: #{@base} is not an HTTP URL." unless uri.is_a?(URI::HTTP)

        host = uri.hostname or raise ArgumentError, "#{@name}: #{@base} has no host."
        Net::HTTP.start(host, uri.port, use_ssl: uri.scheme == "https",
                                        open_timeout: 10, read_timeout: 30) do |http|
          http.send_request(method, uri.request_uri, body, @headers.merge(headers))
        end
      end

      # Sends JSON and reads JSON. A status that is not 2xx raises an error.
      def call(method, path, body = nil)
        response = send_request(method, path, body.nil? ? nil : JSON.generate(body))
        unless response.is_a?(Net::HTTPSuccess)
          raise "#{@name}: #{method} #{path} gave #{response.code}: #{response.body}"
        end

        JSON.parse(response.body.to_s)
      end
    end
  end
end
