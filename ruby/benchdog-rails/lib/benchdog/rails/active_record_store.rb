# frozen_string_literal: true

require "json"

module Benchdog
  module Rails
    # A Benchdog store in two ActiveRecord tables. `rails generate benchdog:install` writes the
    # migration. A write locks the environment row, so the audit chain has no gap.
    class ActiveRecordStore
      def capabilities = CAPABILITIES

      def load(environment)
        text = environments.where(name: environment).pick(:flag_set)
        text ? JSON.parse(text) : Store.empty_set(environment)
      end

      def version(environment) = environments.where(name: environment).pick(:version).to_i.to_s

      def write(environment, change, audit)
        environments.create_or_find_by!(name: environment) do |row|
          row.flag_set = JSON.generate(Store.empty_set(environment))
          row.version = 0
        end
        environments.transaction { write_locked(environment, change, audit) }
      end

      def audit_log(environment)
        audits.where(environment: environment).order(:seq).pluck(:entry).map { |text| JSON.parse(text) }
      end

      private

      # Loads ActiveRecord::Base at the first use. The records load with it (see benchdog/rails.rb).
      def environments = ::ActiveRecord::Base.then { EnvironmentRecord }

      def audits = ::ActiveRecord::Base.then { AuditRecord }

      def write_locked(environment, change, audit)
        row = environments.lock.find_by!(name: environment)
        set = JSON.parse(row.flag_set)
        last = audits.where(environment: environment).order(seq: :desc).pick(:entry)
        entry = Store.next_audit_entry(environment, last && JSON.parse(last), set, change, audit)
        row.update!(flag_set: JSON.generate(Store.apply_change(set, change)), version: row.version + 1)
        audits.create!(environment: environment, seq: entry["seq"], entry: JSON.generate(entry))
        entry
      end
    end
  end
end
