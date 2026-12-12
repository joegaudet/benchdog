# frozen_string_literal: true

module Benchdog
  module Migrate
    # The database of the app, through the ActiveRecord connection. The ledger SQL of this gem
    # uses `?` for each parameter. A manifest statement has the placeholders of its driver.
    class Db
      def initialize(connection = nil, &block)
        @connection = block || -> { connection || ::ActiveRecord::Base.connection }
      end

      def connection = @connection.call

      def numbered? = connection.adapter_name.match?(/postg/i)

      # Rows as hashes with string keys.
      def select(sql, binds = [])
        connection.exec_query(prepare(sql), "Benchdog Migrate", cast(binds)).to_a
      end

      def value(sql, binds = [])
        select(sql, binds).first&.values&.first
      end

      # The number of rows that the statement changed.
      def exec(sql, binds = [])
        connection.exec_update(prepare(sql), "Benchdog Migrate", cast(binds))
      end

      # Runs a statement of a manifest. `values` has a value for each parameter name.
      def run(statement, values = {})
        binds = statement.fetch("binds").map { |name| values.fetch(name) { values.fetch(name.to_sym) } }
        connection.exec_query(statement.fetch("sql"), "Benchdog Migrate", cast(binds))
      end

      def run_update(statement, values = {})
        binds = statement.fetch("binds").map { |name| values.fetch(name) { values.fetch(name.to_sym) } }
        connection.exec_update(statement.fetch("sql"), "Benchdog Migrate", cast(binds))
      end

      def transaction(&) = connection.transaction(requires_new: true, &)

      def table?(name) = connection.table_exists?(name)
      def column?(table, column) = connection.column_exists?(table, column)

      private

      # `?` becomes `$1`, `$2` on PostgreSQL.
      def prepare(sql)
        return sql unless numbered?

        index = 0
        sql.gsub("?") { "$#{index += 1}" }
      end

      def cast(binds)
        binds.map { |value| value.is_a?(Time) ? value.utc.strftime("%Y-%m-%d %H:%M:%S.%6N") : value }
      end
    end
  end
end
