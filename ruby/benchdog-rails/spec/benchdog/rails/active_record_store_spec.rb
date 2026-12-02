# frozen_string_literal: true

require "benchdog/spec/store_examples"

RSpec.describe Benchdog::Rails::ActiveRecordStore do
  it_behaves_like "a Benchdog store" do
    let(:store) { described_class.new }
  end
end
