# frozen_string_literal: true

require "json"
require "net/http"
require "uri"
require "benchdog/authz"

module Benchdog
  module Authz
    # User management through the management API of the IdP (decision 12). Benchdog keeps no
    # user table: these calls go to the IdP. Each adapter has the same methods as the
    # `DirectoryAdapter` of @benchdog-ts/authz: `list`, `get`, `invite`, `block`, `unblock`,
    # `remove` and `set_idp_roles`. A user is a hash with string keys: "id", and "email",
    # "name", "blocked", "roles" and "tenant" when the IdP gives them.
    #
    # Each adapter takes a `transport:`, a callable `(method, url, headers, body)` that gives
    # `[status, body]`. The default sends the request with net/http. A test can give a scripted
    # transport.
    module Directory
      # Raised when the IdP refuses a call, or when the call cannot work with this IdP.
      class Error < StandardError; end

      # Sends a request with net/http and gives `[status, body]`.
      NET_HTTP = lambda do |method, url, headers, body|
        uri = URI.parse(url)
        raise ArgumentError, "Directory: #{url} is not an HTTP URL." unless uri.is_a?(URI::HTTP)

        host = uri.hostname or raise ArgumentError, "Directory: #{url} has no host."
        response = Net::HTTP.start(host, uri.port, use_ssl: uri.scheme == "https",
                                                   open_timeout: 10, read_timeout: 30) do |http|
          http.send_request(method, uri.request_uri, body, headers)
        end
        [response.code.to_i, response.body]
      end

      module_function

      # Encodes one segment of a path, as `encodeURIComponent` does.
      def segment(text)
        URI.encode_uri_component(text)
      end

      # A query string, as `URLSearchParams` makes it.
      def query(params)
        URI.encode_www_form(params)
      end

      # True when the text is there and is not empty.
      def given?(text)
        !text.nil? && !text.empty?
      end

      # Gives the hash with only the keys that have a value.
      def present(hash)
        hash.reject { |_key, value| value.nil? || value == "" }
      end

      # A JSON client for one IdP API. `headers` is a callable that gives the headers of each
      # request (a token can change). A 404 gives nil, and so does a response with no body.
      class Api
        def initialize(name, base, transport, headers)
          @name = name
          @base = base
          @transport = transport
          @headers = headers
        end

        def call(method, path, body = nil)
          headers = @headers.call
          headers = headers.merge("content-type" => "application/json") unless body.nil?
          status, text = @transport.call(method, "#{@base}#{path}", headers, body.nil? ? nil : JSON.generate(body))
          return nil if status == 404
          raise Error, "#{@name}: #{method} #{path} gave #{status}" unless (200..299).cover?(status)
          return nil if status == 204 || text.nil? || text.empty?

          JSON.parse(text)
        end
      end
    end
  end
end

require_relative "directory/auth0"
require_relative "directory/clerk"
require_relative "directory/workos"
require_relative "directory/supabase"
require_relative "directory/firebase"
require_relative "directory/workos_webhook"
