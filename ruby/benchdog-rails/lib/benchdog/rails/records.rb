# frozen_string_literal: true

module Benchdog
  module Rails
    # One row for each environment: the flag set as JSON text, and a version that each write adds 1 to.
    class EnvironmentRecord < ::ActiveRecord::Base
      self.table_name = "benchdog_environments"
    end

    # One row for each audit entry, as JSON text. JSON text keeps each value of the hashed entry
    # the same in each database.
    class AuditRecord < ::ActiveRecord::Base
      self.table_name = "benchdog_audit_entries"
    end
  end
end
