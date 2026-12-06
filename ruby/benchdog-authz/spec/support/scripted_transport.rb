# frozen_string_literal: true

require "json"
require "uri"

# A transport that checks each request against a script, in order, and gives the scripted
# answer. It is the Ruby form of `scriptedFetch` in @benchdog-ts/authz-tests. Each step has
# `method`, `path` (the path and the query), and optionally `body` (the JSON body that the
# request must send, with symbol or string keys), `status` (default 200) and `response` (a JSON value).
class ScriptedTransport
  attr_reader :requests

  def initialize(steps)
    @queue = steps.dup
    @requests = []
  end

  def call(method, url, headers, body)
    uri = URI.parse(url)
    @requests << { "url" => url, "headers" => headers, "body" => body && JSON.parse(body) }
    step = @queue.shift || {}
    expect_same({ method: step[:method], path: step[:path] }, { method: method, path: uri.request_uri })
    expect_same(JSON.parse(JSON.generate(step[:body])), body && JSON.parse(body)) if step.key?(:body)
    status = step.fetch(:status, 200)
    [status, status == 204 || !step.key?(:response) ? nil : JSON.generate(step[:response])]
  end

  # The steps that the adapter did not use.
  def remaining
    @queue
  end

  private

  def expect_same(want, got)
    return if want == got

    RSpec::Expectations.fail_with("The request is not the scripted one.\nwant: #{want.inspect}\n got: #{got.inspect}")
  end
end
