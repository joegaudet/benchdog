# frozen_string_literal: true

RSpec.describe Benchdog::Observe do
  def self.vectors(name) = Vectors.read("vectors/observe/#{name}")

  it "has the OBSERVE_VERSION of spec/OBSERVE_VERSION" do
    expect(described_class::VERSION).to eq(File.read(File.join(Vectors::DIR, "OBSERVE_VERSION")).strip)
  end

  describe ".validate_event" do
    let(:schema) { self.class.vectors("events.json").fetch("schema") }

    vectors("events.json").fetch("cases").each do |c|
      it c.fetch("name") do
        expect(described_class.validate_event(schema, c.fetch("event"), c.fetch("properties")))
          .to eq(c.fetch("expect"))
      end
    end
  end

  describe ".should_expose?" do
    vectors("exposure.json").fetch("cases").each do |c|
      it c.fetch("name") do
        seen = {}
        expect(c.fetch("evaluations").map { |e| described_class.should_expose?(seen, e) }).to eq(c.fetch("expose"))
      end
    end
  end

  describe ".consent_decision" do
    vectors("consent.json").fetch("cases").each do |c|
      it c.fetch("name") do
        expect(described_class.consent_decision(c.fetch("state"), c.fetch("kind"))).to eq(c.fetch("expect"))
      end
    end
  end

  describe ".redact" do
    vectors("redact.json").fetch("cases").each do |c|
      it c.fetch("name") do
        if c.key?("output")
          expect(described_class.redact(c.fetch("input"), c.fetch("rules"))).to eq(c.fetch("output"))
        else
          expect { described_class.redact(c.fetch("input"), c.fetch("rules")) }.to raise_error(ArgumentError)
        end
      end
    end
  end

  describe ".replay_masked?" do
    let(:unmask) { self.class.vectors("replay.json").fetch("unmask") }

    vectors("replay.json").fetch("cases").each do |c|
      it c.fetch("name") do
        expect(described_class.replay_masked?(unmask, c.fetch("path"))).to eq(c.fetch("masked"))
      end
    end
  end

  describe ".fingerprint" do
    vectors("fingerprint.json").fetch("cases").each do |c|
      it c.fetch("name") do
        expect([described_class.fingerprint_text(c.fetch("error")), described_class.fingerprint(c.fetch("error"))])
          .to eq([c.fetch("text"), c.fetch("fingerprint")])
      end
    end
  end

  describe "the client payload" do
    let(:doc) { self.class.vectors("payload.json") }

    vectors("payload.json").fetch("cases").each do |c|
      it c.fetch("name") do
        payload = Benchdog.client_payload(doc.fetch("flagSet"), c.fetch("context"),
                                          now: Time.iso8601(doc.fetch("now")), rules: c["rules"])
        expect(payload).to eq(c.fetch("expect"))
      end
    end
  end

  describe ".event_record" do
    vectors("track.json").fetch("cases").each do |c|
      it c.fetch("name") do
        expect(described_class.event_record(c.fetch("event"))).to eq(c.fetch("expect"))
      end
    end
  end

  describe ".initial_consent and .consent_mode" do
    doc = vectors("consent-mode.json")
    doc.fetch("initial").each do |c|
      it "initial_consent: #{c.fetch('name')}" do
        expect(described_class.initial_consent(c.fetch("mode"), c.fetch("gpc"))).to eq(c.fetch("expect"))
      end
    end
    doc.fetch("cases").each do |c|
      it "consent_mode: #{c.fetch('name')}" do
        expect(described_class.consent_mode(c.fetch("state"))).to eq(c.fetch("expect"))
      end
    end
  end

  describe "code links (section 11)" do
    def code_function(name)
      {
        "codeOrigin" => :code_origin, "inApp" => :in_app?, "frameList" => :frame_list,
        "contextWindow" => :context_window, "sourcePath" => :source_path, "mapPath" => :map_path,
        "hostLink" => :host_link, "httpsRemote" => :https_remote, "releaseCode" => :release_code
      }.fetch(name)
    end

    vectors("code.json").fetch("cases").each do |c|
      it "#{c.fetch('fn')}: #{c.fetch('name')}" do
        expect(described_class.public_send(code_function(c.fetch("fn")), *c.fetch("args"))).to eq(c.fetch("expect"))
      end
    end
  end
end
