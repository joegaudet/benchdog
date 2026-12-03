# frozen_string_literal: true

module Benchdog
  # The routes that read the user, the environments, the audience and the client payload.
  class AdminApi
    # The text of GET /flags/:key/check for each step that can decide an evaluation.
    CHECK_REASONS = {
      "disabled" => "The flag is off",
      "prerequisite" => "A prerequisite flag does not have the necessary variation",
      "boolean" => "The flag is on for each actor",
      "actor" => "The actor is in the actor list",
      "group" => "The actor is in a group of the flag",
      "expression" => "The actor matches the expression, with no attributes",
      "rule" => "A rule matches",
      "percentageOfActors" => "The actor is in the percentage of actors",
      "percentageOfTime" => "The percentage of time gate is on for this request",
      "fallthrough" => "No gate matches"
    }.freeze

    # A Rack body for GET /stream: a comment at the start, one event for each change, and a
    # keep-alive comment when nothing happens. The server calls `close` when the client goes.
    class EventStream
      def initialize(feed, env, keep_alive)
        @queue = Thread::Queue.new
        event = "event: change\ndata: #{JSON.generate('environment' => env)}\n\n"
        # Subscribe now, so a write after the response starts is not lost.
        @unsubscribe = feed.subscribe(env) { @queue << event }
        @keep_alive = keep_alive
      end

      def each
        yield ": connected\n\n"
        loop { yield @queue.pop(timeout: @keep_alive) || ": keep-alive\n\n" }
      end

      def close = @unsubscribe.call
    end

    private

    def groups = @options[:groups].to_h

    def capabilities(request)
      signed_in(request)
      json({ "backend" => @options.fetch(:backend, "benchdog"), "capabilities" => @store.capabilities,
             "audience" => true })
    end

    def me(request)
      user = signed_in(request)
      roles = @environments.to_h { |e| [e[:name], role(user, e[:name])] }.compact
      json({ "user" => user, "roles" => roles })
    end

    def references(request)
      any_role(signed_in(request))
      refs = @options[:references] or raise not_found("Code references are not configured")
      json(refs.respond_to?(:call) ? refs.call : refs)
    end

    def environments(request)
      signed_in(request)
      json({ "environments" => @environments.map do |e|
        { "name" => e[:name], "protected" => e.fetch(:protected, false), "promotesTo" => e[:promotes_to] }
      end })
    end

    def client(request)
      user = @options.fetch(:authenticate).call(request.env)&.transform_keys(&:to_s)
      env = environment(request.query.fetch("env", @environments.first[:name]))
      actor_for = @options[:actor_for]
      actor = actor_for ? actor_for.call(request.env, user) : user && { "id" => user["id"] }
      rules = @options[:observe_rules]
      json(Benchdog.client_payload(@store.load(env), actor ? { "actor" => actor } : {}, groups: groups, rules: rules))
    end

    def audience(request)
      user = signed_in(request)
      env = query_environment(request)
      need(user, env, "viewer")
      options = @options[:audience].to_h
      descriptions = options[:groups].to_a.to_h { |g| g.transform_keys(&:to_s).values_at("key", "description") }
      flags = flags_by_group(env)
      keys = (descriptions.keys + groups.keys + flags.keys).uniq.sort
      lookup = !options[:lookup_actors].nil?
      json({
             "groups" => keys.map { |k| audience_group(k, descriptions[k], flags) },
             "actorTypes" => options[:actor_types].to_a.map do |t|
               t.transform_keys(&:to_s).merge("lookup" => lookup)
             end,
             "actorLookup" => lookup
           })
    end

    def flags_by_group(env)
      pairs = @store.load(env)["flags"].values.flat_map do |flag|
        flag.dig("gates", "groups").to_a.uniq.map { |key| [key, flag["key"]] }
      end
      pairs.group_by(&:first).transform_values { |list| list.map(&:last) }
    end

    def audience_group(key, description, flags)
      { "key" => key, "description" => description, "registered" => groups.key?(key),
        "flags" => flags.fetch(key, []).sort }.compact
    end

    def actors(request)
      user = signed_in(request)
      any_role(user)
      q = request.query
      raise invalid("\"q\" or \"ids\" is required") unless q.key?("q") || q.key?("ids")

      query = actor_query(q)
      lookup = @options[:audience].to_h[:lookup_actors]
      found = lookup&.call(query, user)
      json({ "actors" => found.to_a.first(query[:limit]) })
    end

    def actor_query(params)
      ids = params["ids"]&.split(",")&.reject(&:empty?)
      ids = ids&.first(50)
      asked = Float(params["limit"].to_s, exception: false)
      # With "ids", the default is one actor for each id.
      wanted = asked&.finite? ? asked.truncate : (ids&.size || 10)
      { ids: ids, q: ids ? nil : params["q"], type: params["type"], limit: wanted.clamp(1, 50) }.compact
    end

    def check(request, key)
      user = signed_in(request)
      env = query_environment(request)
      need(user, env, "viewer")
      id = request.query["actor"]
      raise invalid("\"actor\" is required") if id.nil? || id.empty?

      set = @store.load(env)
      flag = set["flags"][key] or raise not_found("No flag \"#{key}\" in #{env}")
      # The actor has an id only, so an expression or a group that reads an attribute sees none.
      actor = { "id" => id }
      result = Benchdog.evaluate(set, key, { "actor" => actor }, nil, groups: groups)
      json({ "enabled" => !result.variation.nil? && result.variation != flag.fetch("offVariation", "off"),
             "reason" => check_reason(result, flag, actor) })
    end

    def check_reason(result, flag, actor)
      group = flag.dig("gates", "groups").to_a.find { |name| groups[name]&.call(actor) == true }
      case result.gate
      when nil then "The flag is not valid"
      when "group" then group ? "The actor is in the group \"#{group}\"" : CHECK_REASONS["group"]
      when "rule" then result.rule_id ? "The rule \"#{result.rule_id}\" matches" : CHECK_REASONS["rule"]
      else CHECK_REASONS.fetch(result.gate)
      end
    end

    def stream(request)
      env = environment(request.query.fetch("env", @environments.first[:name]))
      body = EventStream.new(@feed, env, @options.fetch(:keep_alive, 25.0))
      [200, { "content-type" => "text/event-stream", "cache-control" => "no-cache" }, body]
    end
  end
end
