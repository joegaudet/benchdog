# frozen_string_literal: true

require_relative "../../fixtures/vendor/bundle/ruby/3.3.0/gems/wrapper-1.0/lib/wrapper"

RSpec.describe Benchdog::Otel::Code do
  let(:otel) { Benchdog::Otel }
  let(:this_file) { "spec/benchdog/otel/code_spec.rb" }

  def origin(name) = code_of(spans.find { |s| s.name == name }.attributes)

  it "puts the caller of traced on its span, relative to the project root" do
    configure_otel(project_root: File.expand_path("../../..", __dir__))
    line = __LINE__ + 1
    result = otel.traced("PaymentService.charge") { |span| span.class.name }
    expect(result).to eq("OpenTelemetry::SDK::Trace::Span")
    expect(origin("PaymentService.charge").slice("code.file.path", "code.line.number"))
      .to eq("code.file.path" => this_file, "code.line.number" => line)
    expect(origin("PaymentService.charge")["code.function.name"]).to be_a(String)
  end

  it "skips the library frames: the origin is the first frame in the app" do
    configure_otel(project_root: File.expand_path("../../..", __dir__))
    line = __LINE__ + 1
    Wrapper.around("wrapped") { nil }
    expect(origin("wrapped").slice("code.file.path", "code.line.number"))
      .to eq("code.file.path" => this_file, "code.line.number" => line)
  end

  it "puts the caller of run_job on the consumer span" do
    configure_otel(project_root: File.expand_path("../../..", __dir__))
    line = __LINE__ + 1
    otel.run_job("send-receipt", { "order" => 7 }) { nil }
    expect(origin("process send-receipt").slice("code.file.path", "code.line.number"))
      .to eq("code.file.path" => this_file, "code.line.number" => line)
  end

  it "keeps the absolute path of a file outside the project root" do
    configure_otel(project_root: fixture("shop"))
    otel.traced("outside") { nil }
    expect(origin("outside")["code.file.path"]).to eq(File.expand_path(__FILE__))
  end

  it "sets no code attribute with code_origin: false" do
    configure_otel(code_origin: false)
    otel.traced("plain") { nil }
    otel.run_job("send-receipt", {}) { nil }
    expect(spans.map { |s| code_of(s.attributes) }).to eq([{}, {}])
  end

  describe "log_fields" do
    it "adds the caller at warn and above by default, and keeps the old call" do
      configure_otel(project_root: File.expand_path("../../..", __dir__))
      line = __LINE__ + 1
      warn_fields = otel.log_fields(:warn)
      expect(warn_fields.slice("code.file.path", "code.line.number"))
        .to eq("code.file.path" => this_file, "code.line.number" => line)
      expect(warn_fields["code.function.name"]).to be_a(String)
      expect(otel.log_fields(:info)).to eq({})
      expect(otel.log_fields(Logger::ERROR)).to include("code.line.number" => line + 5)
      expect(otel.log_fields).to eq({})
    end

    it "adds the caller at all levels with log_code_origin: :all, and at none with false" do
      configure_otel(project_root: File.expand_path("../../..", __dir__), log_code_origin: :all)
      expect(otel.log_fields(:debug)).to include("code.file.path" => this_file)
      expect(otel.log_tag(:info)).to include("code.file.path=#{this_file} code.line.number=#{__LINE__}")
      configure_otel(log_code_origin: false)
      expect(otel.log_fields(:error)).to eq({})
    end

    it "gives the trace ids and the caller in a span" do
      configure_otel(project_root: File.expand_path("../../..", __dir__))
      fields = otel.traced("checkout") { otel.log_fields("WARN") }
      expect(fields.keys).to eq(%w[trace_id span_id code.function.name code.file.path code.line.number])
      expect(fields["span_id"]).to eq(spans.first.hex_span_id)
    end
  end

  describe "the resource" do
    def vcs = spans.first.resource.attribute_enumerator.to_h.select { |key, _| key.start_with?("vcs.") }

    it "has the repository and the commit of the options" do
      configure_otel(repository_url: "https://github.com/alder/shop", commit: "3f9a2c1d")
      otel.traced("x") { nil }
      expect(vcs).to eq("vcs.repository.url.full" => "https://github.com/alder/shop",
                        "vcs.ref.head.revision" => "3f9a2c1d")
    end

    it "reads them from the environment by default, and leaves them out when they are not known" do
      stub_const("ENV", { "GITHUB_SHA" => "3F9A2C1D0000",
                          "BENCHDOG_REPOSITORY_URL" => "git@github.com:alder/shop.git" })
      configure_otel
      otel.traced("x") { nil }
      expect(vcs).to eq("vcs.repository.url.full" => "https://github.com/alder/shop",
                        "vcs.ref.head.revision" => "3f9a2c1d0000")
      stub_const("ENV", {})
      configure_otel
      otel.traced("y") { nil }
      expect(vcs).to eq({})
    end
  end
end
