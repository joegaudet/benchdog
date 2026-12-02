# frozen_string_literal: true

# The tables of the Benchdog ActiveRecord store.
class CreateBenchdogTables < ActiveRecord::Migration[8.1]
  def change
    create_table :benchdog_environments do |t|
      t.string :name, null: false, index: { unique: true }
      t.text :flag_set, null: false
      t.integer :version, null: false, default: 0
    end

    create_table :benchdog_audit_entries do |t|
      t.string :environment, null: false
      t.integer :seq, null: false
      t.text :entry, null: false
      t.index %i[environment seq], unique: true
    end
  end
end
