# frozen_string_literal: true

require "generators/benchdog/install/install_generator"

RSpec.describe Benchdog::Generators::InstallGenerator do
  it "writes the migration for the two Benchdog tables" do
    dir = Dir.mktmpdir
    described_class.start(["--quiet"], destination_root: dir)
    files = Dir["#{dir}/db/migrate/*_create_benchdog_tables.rb"]
    expect(files.size).to eq(1)
    expect(File.read(files.first)).to include("ActiveRecord::Migration[#{ActiveRecord::Migration.current_version}]")
  end

  it "makes the tables that the store uses" do
    expect(ActiveRecord::Base.connection.tables).to include("benchdog_environments", "benchdog_audit_entries")
  end
end
