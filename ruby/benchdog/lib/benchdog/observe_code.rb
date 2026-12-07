# frozen_string_literal: true

require "uri"

module Benchdog
  # Code origin and code links (spec/OBSERVE.md section 11).
  module Observe
    # The most frames in benchdog.frames.
    MAX_FRAMES = 50
    # The in-app frames that keep their context lines.
    CONTEXT_FRAMES = 5
    # The most characters of one context line.
    CONTEXT_LINE_CHARS = 200
    # A commit of 7 to 40 hex digits.
    COMMIT = /\A[0-9a-fA-F]{7,40}\z/
    CODE_HOSTS = { "github.com" => "github", "gitlab.com" => "gitlab", "bitbucket.org" => "bitbucket" }.freeze
    LIBRARY_PARTS = %w[node_modules/ site-packages/ dist-packages/ gems/ vendor/bundle/ lib/ruby/ lib/python3].freeze
    # The characters that the URI component encoding keeps.
    URI_COMPONENT = /[^A-Za-z0-9\-_.!~*'()]/

    module_function

    # The code origin of the attributes, with the old names as a fallback (section 11.1).
    def code_origin(attributes)
      pick = ->(name, old) { attributes[name].nil? ? attributes[old] : attributes[name] }
      file = code_text(pick.call("code.file.path", "code.filepath"))
      return nil unless file

      function = code_text(pick.call("code.function.name", "code.function"))
      line = whole(pick.call("code.line.number", "code.lineno"))
      column = whole(pick.call("code.column.number", "code.column"))
      # @type var origin: Hash[String, untyped]
      origin = {}
      origin["function"] = function if function
      origin["file"] = file
      origin["line"] = line if line
      origin["column"] = column if column
      origin
    end

    # false for a file in a library (section 11.2).
    def in_app?(file)
      return false if file.empty? || file.start_with?("node:", "internal/", "<")

      LIBRARY_PARTS.none? { |part| file.include?("/#{part}") || file.start_with?(part) }
    end

    # The frame list of benchdog.frames (section 11.3).
    def frame_list(frames)
      with_context = 0
      frames.first(MAX_FRAMES).map do |frame|
        item = frame.except("column", "context")
        item["column"] = frame["column"] unless frame["column"].nil?
        if frame["context"] && frame["inApp"] && with_context < CONTEXT_FRAMES
          item["context"] = frame["context"]
          with_context += 1
        end
        item
      end
    end

    # 3 lines before line hit, the line and 1 line after (section 11.3).
    def context_window(lines, hit)
      return nil unless hit.is_a?(Integer) && hit >= 1 && hit <= lines.length

      start = [1, hit - 3].max
      last = [lines.length, hit + 1].min
      { "start" => start, "hit" => hit, "lines" => lines[(start - 1)...last].to_a.map { |l| l[0, CONTEXT_LINE_CHARS] } }
    end

    # The normal form of the path of a browser source (section 11.4).
    def source_path(file)
      file.sub(/\?.*\z/m, "").sub(%r{\Awebpack://[^/]*/}, "").sub(%r{\A(\./)+}, "")
    end

    # The path in the repository: the first path map that matches (section 11.4).
    def map_path(file, path_maps)
      map = path_maps.find { |m| !m["from"].empty? && file.start_with?(m["from"]) }
      mapped = map ? map["to"] + file[map["from"].length..].to_s : file
      mapped.sub(%r{\A/+}, "")
    end

    # The base URL and the kind of an allowed https repository URL (section 11.5).
    def code_host(repository_url, hosts = {})
      uri = URI.parse(repository_url)
      return nil unless uri.scheme == "https" && uri.host

      host = uri.port == 443 ? uri.host.downcase : "#{uri.host.downcase}:#{uri.port}"
      kind = CODE_HOSTS[host] || hosts[host]
      kind ? { "base" => "https://#{host}#{trim_repository(uri.path.to_s)}", "kind" => kind } : nil
    rescue URI::Error
      nil
    end

    # The link to a line of a file at a commit on the repository host (section 11.5).
    def host_link(repository_url, commit, path, line, hosts = {})
      host = code_host(repository_url, hosts)
      return nil unless host && COMMIT.match?(commit)

      parts = path.split("/", -1)
      return nil if path.empty? || parts.include?("..")

      encoded = parts.map { |part| encode_component(part) }.join("/")
      sha = commit.downcase
      case host["kind"]
      when "gitlab" then "#{host['base']}/-/blob/#{sha}/#{encoded}#L#{line}"
      when "bitbucket" then "#{host['base']}/src/#{sha}/#{encoded}#lines-#{line}"
      else "#{host['base']}/blob/#{sha}/#{encoded}#L#{line}"
      end
    end

    # The https URL of a git remote (section 11.5).
    def https_remote(remote)
      if (scp = /\A[\w.-]+@([\w.-]+):(.+)\z/.match(remote))
        trim_repository("https://#{scp[1]}/#{scp[2]}")
      elsif (ssh = %r{\Assh://[\w.-]+@([\w.-]+)(?::\d+)?/(.+)\z}.match(remote))
        trim_repository("https://#{ssh[1]}/#{ssh[2]}")
      elsif %r{\Ahttps://[^/]+}.match?(remote)
        trim_repository(remote)
      end
    end

    # The repository and the commit of a release, from the environment variables (section 11.5).
    def release_code(env)
      # @type var out: Hash[String, String]
      out = {}
      repository = release_repository(env)
      out["repositoryUrl"] = repository if repository
      commit = %w[BENCHDOG_COMMIT GITHUB_SHA CI_COMMIT_SHA SOURCE_VERSION].map { |n| env[n] }
                                                                          .find { |v| v && COMMIT.match?(v) }
      out["commit"] = commit.downcase if commit
      out
    end

    def release_repository(env)
      given = env["BENCHDOG_REPOSITORY_URL"].to_s
      return https_remote(given) unless given.empty?
      return github_repository(env) unless env["GITHUB_REPOSITORY"].to_s.empty?

      project = env["CI_PROJECT_URL"].to_s
      project.start_with?("https://") ? project : nil
    end

    def github_repository(env)
      server = env["GITHUB_SERVER_URL"].to_s
      server = "https://github.com" if server.empty?
      "#{server.sub(%r{/+\z}, '')}/#{env['GITHUB_REPOSITORY']}"
    end

    def encode_component(part) = part.gsub(URI_COMPONENT) { |c| c.bytes.map { |b| format("%%%02X", b) }.join }

    def code_text(value) = value.is_a?(String) && !value.empty? ? value : nil

    def whole(value)
      value = value.to_i if value.is_a?(String) && /\A\d+\z/.match?(value)
      value = value.to_i if value.is_a?(Float) && value.finite? && value == value.floor
      value.is_a?(Integer) && value >= 1 ? value : nil
    end

    def trim_repository(path) = path.sub(%r{/+\z}, "").delete_suffix(".git").sub(%r{/+\z}, "")
  end
end
