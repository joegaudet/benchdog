import { readFileSync, readdirSync } from 'node:fs'

import type {
  EventCount,
  EventCountQuery,
  LogQuery,
  LogRecord,
  ObserveStore,
  SpanRecord,
} from '@benchdog-ts/core'

import { isoToNanos, nanosToIso } from './otlp.js'

/** How to reach ClickHouse over its HTTP interface (port 8123). */
export interface ClickHouseOptions {
  /** For example `http://localhost:8123`. A user and a password in the URL are also used. */
  url: string
  /** Default `benchdog`. */
  database?: string
  username?: string
  password?: string
  fetch?: typeof globalThis.fetch
}

/** A parameter of a query. ClickHouse binds it as `{name:Type}`, so no value is in the SQL. */
type Param = string | number | bigint

/** A small client for the ClickHouse HTTP interface. It has no dependencies. */
export class ClickHouseClient {
  readonly database: string
  private readonly options: ClickHouseOptions

  constructor(options: ClickHouseOptions) {
    this.options = options
    this.database = options.database ?? 'benchdog'
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(this.database)) {
      throw new Error(`The database name "${this.database}" is not a plain identifier`)
    }
  }

  private async send(sql: string, params: Record<string, Param> = {}): Promise<string> {
    const url = new URL(this.options.url)
    const username = this.options.username ?? decodeURIComponent(url.username)
    const password = this.options.password ?? decodeURIComponent(url.password)
    url.username = ''
    url.password = ''
    for (const [name, value] of Object.entries(params)) {
      url.searchParams.set(`param_${name}`, String(value))
    }
    const headers: Record<string, string> = { 'content-type': 'text/plain; charset=utf-8' }
    if (username) headers['x-clickhouse-user'] = username
    if (password) headers['x-clickhouse-key'] = password
    const response = await (this.options.fetch ?? globalThis.fetch)(url, {
      method: 'POST',
      headers,
      body: sql,
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`ClickHouse: ${text.trim()}`)
    return text
  }

  /** Runs a statement that gives no rows. */
  async exec(sql: string, params?: Record<string, Param>): Promise<void> {
    await this.send(sql, params)
  }

  /** Runs a query, and gives its rows (`FORMAT JSONEachRow`). */
  async query<T>(sql: string, params?: Record<string, Param>): Promise<T[]> {
    const text = await this.send(`${sql}\nFORMAT JSONEachRow`, params)
    return text
      .split('\n')
      .filter(line => line !== '')
      .map(line => JSON.parse(line) as T)
  }
}

const SCHEMA_DIR = new URL('../schema/', import.meta.url)

/** The schema files of the package, in order. Each one is a list of idempotent statements. */
export function schemaFiles(): { name: string; sql: string }[] {
  return readdirSync(SCHEMA_DIR)
    .filter(name => name.endsWith('.sql'))
    .sort()
    .map(name => ({ name, sql: readFileSync(new URL(name, SCHEMA_DIR), 'utf8') }))
}

/** The statements of a schema file, for one database. */
export function schemaStatements(sql: string, database: string): string[] {
  return sql
    .replace(/--[^\n]*/g, '')
    .replaceAll('{db}', database)
    .split(';')
    .map(statement => statement.trim())
    .filter(statement => statement !== '')
}

/** The number of days that ClickHouse keeps each type of data (TTL). */
export interface Retention {
  /** Spans. Default 14. */
  tracesDays?: number
  /** Log records that are not events. Default 14. */
  logsDays?: number
  /** Analytics events. Default 395 (13 months). */
  eventsDays?: number
}

const TTL_COLUMNS: [keyof Retention, string, string][] = [
  ['tracesDays', 'otel_traces', 'Timestamp'],
  ['tracesDays', 'otel_traces_trace_id_ts', 'Start'],
  ['logsDays', 'otel_logs', 'Timestamp'],
  ['eventsDays', 'bd_events', 'Timestamp'],
]

/**
 * Creates the database and the tables, and applies the retention. Each statement is idempotent,
 * so it is safe to run on each start. The docker compose file runs the same files from
 * `/docker-entrypoint-initdb.d`.
 */
export async function migrate(client: ClickHouseClient, retention: Retention = {}): Promise<void> {
  for (const file of schemaFiles()) {
    for (const statement of schemaStatements(file.sql, client.database)) {
      await client.exec(statement)
    }
  }
  for (const [key, table, column] of TTL_COLUMNS) {
    const days = retention[key]
    if (days === undefined) continue
    if (!Number.isInteger(days) || days < 1)
      throw new RangeError(`${key} must be a whole number of 1 or more`)
    await client.exec(
      `ALTER TABLE ${client.database}.${table} MODIFY TTL toDateTime(${column}) + toIntervalDay(${days})`,
    )
  }
}

const range = `Timestamp >= fromUnixTimestamp64Nano({from:Int64}) AND Timestamp < fromUnixTimestamp64Nano({to:Int64})`

const rangeParams = (query: { from: string; to: string }) => ({
  from: isoToNanos(query.from),
  to: isoToNanos(query.to),
})

interface SpanRow {
  nanos: string
  TraceId: string
  SpanId: string
  ParentSpanId: string
  SpanName: string
  SpanKind: string
  ServiceName: string
  Duration: string | number
  StatusCode: string
  StatusMessage: string
  SpanAttributes: Record<string, string>
  ResourceAttributes: Record<string, string>
}

interface LogRow {
  nanos: string
  TraceId: string
  SpanId: string
  SeverityText: string
  SeverityNumber: number
  ServiceName: string
  Body: string
  EventName: string
  LogAttributes: Record<string, string>
  ResourceAttributes: Record<string, string>
}

/** The {@link ObserveStore} on the Benchdog ClickHouse schema. */
export class ClickHouseObserveStore implements ObserveStore {
  readonly client: ClickHouseClient

  constructor(options: ClickHouseOptions | ClickHouseClient) {
    this.client = options instanceof ClickHouseClient ? options : new ClickHouseClient(options)
  }

  private get db(): string {
    return this.client.database
  }

  async eventCounts(environment: string, query: EventCountQuery): Promise<EventCount[]> {
    const start = query.interval === 'hour' ? 'toStartOfHour' : 'toStartOfDay'
    const rows = await this.client.query<{ name: string; bucket: number; count: string }>(
      `SELECT EventName AS name, toUnixTimestamp(${start}(Timestamp, 'UTC')) AS bucket, count() AS count
       FROM ${this.db}.bd_events
       WHERE Environment = {env:String} AND ${range}
         ${query.name === undefined ? '' : 'AND EventName = {name:String}'}
       GROUP BY name, bucket
       ORDER BY bucket, name`,
      {
        env: environment,
        ...rangeParams(query),
        ...(query.name === undefined ? {} : { name: query.name }),
      },
    )
    return rows.map(r => ({
      name: r.name,
      bucket: new Date(r.bucket * 1000).toISOString(),
      count: Number(r.count),
    }))
  }

  async trace(environment: string, traceId: string): Promise<SpanRecord[]> {
    const rows = await this.client.query<SpanRow>(
      `WITH (SELECT (min(Start), max(End)) FROM ${this.db}.otel_traces_trace_id_ts WHERE TraceId = {trace:String}) AS bounds
       SELECT toString(toUnixTimestamp64Nano(Timestamp)) AS nanos, TraceId, SpanId, ParentSpanId,
              SpanName, SpanKind, ServiceName, Duration, StatusCode, StatusMessage,
              SpanAttributes, ResourceAttributes
       FROM ${this.db}.otel_traces
       WHERE TraceId = {trace:String} AND Environment = {env:String}
         AND toDateTime(Timestamp) >= bounds.1 AND toDateTime(Timestamp) <= bounds.2
       ORDER BY Timestamp, SpanId`,
      { env: environment, trace: traceId },
    )
    return rows.map(r => ({
      timestamp: nanosToIso(r.nanos),
      traceId: r.TraceId,
      spanId: r.SpanId,
      parentSpanId: r.ParentSpanId,
      name: r.SpanName,
      kind: r.SpanKind,
      serviceName: r.ServiceName,
      durationNs: Number(r.Duration),
      statusCode: r.StatusCode,
      statusMessage: r.StatusMessage,
      attributes: r.SpanAttributes,
      resource: r.ResourceAttributes,
    }))
  }

  async logs(environment: string, query: LogQuery): Promise<LogRecord[]> {
    const rows = await this.client.query<LogRow>(
      `SELECT toString(toUnixTimestamp64Nano(Timestamp)) AS nanos, TraceId, SpanId, SeverityText,
              SeverityNumber, ServiceName, Body, EventName, LogAttributes, ResourceAttributes
       FROM ${this.db}.otel_logs
       WHERE Environment = {env:String} AND ${range}
         ${query.q === undefined ? '' : 'AND positionCaseInsensitiveUTF8(Body, {q:String}) > 0'}
         ${query.traceId === undefined ? '' : 'AND TraceId = {trace:String}'}
       ORDER BY Timestamp DESC
       LIMIT {limit:UInt32}`,
      {
        env: environment,
        ...rangeParams(query),
        limit: query.limit,
        ...(query.q === undefined ? {} : { q: query.q }),
        ...(query.traceId === undefined ? {} : { trace: query.traceId }),
      },
    )
    return rows.map(r => ({
      timestamp: nanosToIso(r.nanos),
      traceId: r.TraceId,
      spanId: r.SpanId,
      severityText: r.SeverityText,
      severityNumber: r.SeverityNumber,
      serviceName: r.ServiceName,
      body: r.Body,
      eventName: r.EventName,
      attributes: r.LogAttributes,
      resource: r.ResourceAttributes,
    }))
  }
}
