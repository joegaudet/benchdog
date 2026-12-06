import {
  datetime,
  index as mysqlIndex,
  int,
  longtext,
  mysqlTable,
  varchar,
} from 'drizzle-orm/mysql-core'
import { index as pgIndex, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import {
  index as sqliteIndex,
  integer as sqliteInteger,
  sqliteTable,
  text as sqliteText,
} from 'drizzle-orm/sqlite-core'

// The Benchdog Authz tables (SPEC 11.10). Add the tables of your dialect to your Drizzle schema,
// so that drizzle-kit makes the migration.

/** PostgreSQL. */
export const pgAuthzGrants = pgTable(
  'benchdog_authz_grants',
  { id: text('id').primaryKey(), subject: text('subject').notNull(), data: text('data').notNull() },
  t => [pgIndex('benchdog_authz_grants_subject').on(t.subject)],
)
export const pgAuthzRoles = pgTable('benchdog_authz_roles', {
  name: text('name').primaryKey(),
  data: text('data').notNull(),
})
export const pgAuthzAudit = pgTable('benchdog_authz_audit_entries', {
  seq: integer('seq').primaryKey(),
  hash: text('hash').notNull(),
  at: timestamp('at', { withTimezone: true }).notNull(),
  data: text('data').notNull(),
})

/** MySQL and MariaDB. */
export const mysqlAuthzGrants = mysqlTable(
  'benchdog_authz_grants',
  {
    id: varchar('id', { length: 64 }).primaryKey(),
    subject: varchar('subject', { length: 191 }).notNull(),
    data: longtext('data').notNull(),
  },
  t => [mysqlIndex('benchdog_authz_grants_subject').on(t.subject)],
)
export const mysqlAuthzRoles = mysqlTable('benchdog_authz_roles', {
  name: varchar('name', { length: 191 }).primaryKey(),
  data: longtext('data').notNull(),
})
export const mysqlAuthzAudit = mysqlTable('benchdog_authz_audit_entries', {
  seq: int('seq').primaryKey(),
  hash: varchar('hash', { length: 64 }).notNull(),
  at: datetime('at').notNull(),
  data: longtext('data').notNull(),
})

/** SQLite (libSQL, Turso, D1 and the other async drivers). */
export const sqliteAuthzGrants = sqliteTable(
  'benchdog_authz_grants',
  {
    id: sqliteText('id').primaryKey(),
    subject: sqliteText('subject').notNull(),
    data: sqliteText('data').notNull(),
  },
  t => [sqliteIndex('benchdog_authz_grants_subject').on(t.subject)],
)
export const sqliteAuthzRoles = sqliteTable('benchdog_authz_roles', {
  name: sqliteText('name').primaryKey(),
  data: sqliteText('data').notNull(),
})
export const sqliteAuthzAudit = sqliteTable('benchdog_authz_audit_entries', {
  seq: sqliteInteger('seq').primaryKey(),
  hash: sqliteText('hash').notNull(),
  at: sqliteInteger('at', { mode: 'timestamp_ms' }).notNull(),
  data: sqliteText('data').notNull(),
})

/** The SQL that makes the tables, for each dialect (when you do not use drizzle-kit). */
export const AUTHZ_TABLES_SQL = {
  pg: [
    'CREATE TABLE IF NOT EXISTS benchdog_authz_grants (id text PRIMARY KEY, subject text NOT NULL, data text NOT NULL)',
    'CREATE INDEX IF NOT EXISTS benchdog_authz_grants_subject ON benchdog_authz_grants (subject)',
    'CREATE TABLE IF NOT EXISTS benchdog_authz_roles (name text PRIMARY KEY, data text NOT NULL)',
    'CREATE TABLE IF NOT EXISTS benchdog_authz_audit_entries (seq integer PRIMARY KEY, hash text NOT NULL, at timestamptz NOT NULL, data text NOT NULL)',
  ],
  mysql: [
    'CREATE TABLE IF NOT EXISTS benchdog_authz_grants (id varchar(64) PRIMARY KEY, subject varchar(191) NOT NULL, data longtext NOT NULL, INDEX benchdog_authz_grants_subject (subject))',
    'CREATE TABLE IF NOT EXISTS benchdog_authz_roles (name varchar(191) PRIMARY KEY, data longtext NOT NULL)',
    'CREATE TABLE IF NOT EXISTS benchdog_authz_audit_entries (seq int PRIMARY KEY, hash varchar(64) NOT NULL, at datetime NOT NULL, data longtext NOT NULL)',
  ],
  sqlite: [
    'CREATE TABLE IF NOT EXISTS benchdog_authz_grants (id text PRIMARY KEY, subject text NOT NULL, data text NOT NULL)',
    'CREATE INDEX IF NOT EXISTS benchdog_authz_grants_subject ON benchdog_authz_grants (subject)',
    'CREATE TABLE IF NOT EXISTS benchdog_authz_roles (name text PRIMARY KEY, data text NOT NULL)',
    'CREATE TABLE IF NOT EXISTS benchdog_authz_audit_entries (seq integer PRIMARY KEY, hash text NOT NULL, at integer NOT NULL, data text NOT NULL)',
  ],
} as const
