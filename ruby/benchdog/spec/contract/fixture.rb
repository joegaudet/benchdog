# frozen_string_literal: true

require "json"

# The admin API options of the contract fixture (`CONTRACT_FIXTURE` in
# packages/api-tests/src/index.ts). The Vitest run sends the fixture in BENCHDOG_CONTRACT_FIXTURE,
# so it has one source. The Rails test app uses this file too.
module ContractFixture
  module_function

  def options(store)
    fixture = JSON.parse(ENV.fetch("BENCHDOG_CONTRACT_FIXTURE"))
    roles = fixture.fetch("roles")
    {
      store: store,
      environments: environments(fixture),
      authenticate: lambda { |env|
        id = env["HTTP_AUTHORIZATION"].to_s.delete_prefix("Bearer ")
        roles.key?(id) ? { "id" => id } : nil
      },
      role_for: ->(user, environment) { roles.fetch(user["id"])[environment] },
      actor_for: ->(_env, user) { user && { "id" => "user:#{user['id']}" } },
      cron_secret: fixture.fetch("cronSecret"),
      references: fixture.fetch("references"),
      groups: { "staff" => ->(actor) { actor["id"] == "user:alice" } },
      audience: audience(fixture.fetch("audience"))
    }
  end

  def environments(fixture)
    fixture.fetch("environments").map do |e|
      { name: e.fetch("name"), protected: e.fetch("protected"), promotes_to: e.fetch("promotesTo") }
    end
  end

  def audience(audience)
    actors = audience.fetch("actors")
    {
      groups: audience.fetch("groups"),
      actor_types: audience.fetch("actorTypes"),
      lookup_actors: lambda { |query, _user|
        text = query[:q].to_s.downcase
        actors.select do |a|
          query[:ids] ? query[:ids].include?(a["id"]) : "#{a['id']}\n#{a['name']}".downcase.include?(text)
        end
      }
    }
  end
end
