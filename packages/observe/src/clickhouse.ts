import { readFileSync, readdirSync } from 'node:fs'

import {
  FINGERPRINT_ATTRIBUTE,
  REPLAY_ID_ATTRIBUTE,
  applyObserveChange,
  deviceName,
  observeAuditEntry,
} from '@benchdog-ts/core'
import type {
  AuditInput,
  EventCount,
  EventCountQuery,
  LogQuery,
  LogRecord,
  ObserveAuditEntry,
  ObserveConfig,
  ObserveConfigChange,
  ObserveConfigStore,
  ObserveStore,
  PrivacyStore,
  AliasEntry,
  ConsentEntry,
  SubjectExport,
  ExperimentQuery,
  ExperimentUnit,
  AiModelUsage,
  AlertMetric,
  ReplayChunk,
  ReplayErrorQuery,
  ReplayList,
  ReplayMeta,
  ReplayQuery,
  ReplaySummary,
  TraceQuery,
  TraceSummary,
  IssueEventQuery,
  IssueGroup,
  RejectCount,
  SourceMap,
  SourceMapRelease,
  SourceMapStore,
  SpanRecord,
  TimeRange,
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

  /** Inserts rows (`FORMAT JSONEachRow`). */
  async insert(table: string, rows: Record<string, unknown>[]): Promise<void> {
    await this.send(
      `INSERT INTO ${this.database}.${table} FORMAT JSONEachRow\n${rows.map(r => JSON.stringify(r)).join('\n')}`,
    )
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
  /** Rejected events. Default 30. */
  rejectsDays?: number
  /** Session replay chunks. Default 30. */
  replaysDays?: number
}

const TTL_COLUMNS: [keyof Retention, string, string][] = [
  ['tracesDays', 'otel_traces', 'Timestamp'],
  ['tracesDays', 'otel_traces_trace_id_ts', 'Start'],
  ['logsDays', 'otel_logs', 'Timestamp'],
  ['eventsDays', 'bd_events', 'Timestamp'],
  ['rejectsDays', 'bd_event_rejects', 'Timestamp'],
  ['replaysDays', 'bd_replays', 'Timestamp'],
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

const RANGE = `Timestamp >= fromUnixTimestamp64Nano({from:Int64}) AND Timestamp < fromUnixTimestamp64Nano({to:Int64})`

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

/** An ISO time as a ClickHouse `DateTime64(3)` value in UTC. */
const chTime = (iso: string) => iso.replace('T', ' ').replace(/Z$/, '')
/** A ClickHouse `DateTime64(3)` text in UTC as ISO 8601. */
const isoTime = (text: string) => `${text.replace(' ', 'T')}Z`
/** A list of strings as a ClickHouse `Array(String)` parameter. */
/** The column of the summary of a replay for each signal filter. */
const REPLAY_SIGNAL_COLUMNS = {
  error: 'errors',
  failed: 'failed',
  rage: 'rage',
  dead: 'dead',
} as const

/** The summary of each replay: one row for each `ReplayId`, from the summary columns only. */
const REPLAY_SUMMARY = `ReplayId,
  toString(min(toUnixTimestamp64Nano(Timestamp))) AS start,
  toString(max(toUnixTimestamp64Nano(Timestamp))) AS end,
  count() AS chunks,
  argMin(SessionId, Timestamp) AS session,
  argMin(UserId, Timestamp) AS user,
  argMin(AnonymousId, Timestamp) AS anonymous,
  argMin(Release, Timestamp) AS release,
  max(PageLoad) AS page,
  argMinIf(EntryUrl, Timestamp, EntryUrl != '') AS entry,
  argMinIf(UserAgent, Timestamp, UserAgent != '') AS agent,
  sum(ActiveMs) AS active,
  sum(Errors) AS errors,
  sum(FailedRequests) AS failed,
  sum(RageClicks) AS rage,
  sum(DeadClicks) AS dead,
  sum(ConsoleErrors) AS console`

interface ReplayRow {
  ReplayId: string
  start: string
  end: string
  chunks: string
  session: string
  user: string
  anonymous: string
  release: string
  page: string
  entry: string
  agent: string
  active: string
  errors: string
  failed: string
  rage: string
  dead: string
  console: string
}

const replaySummary = (r: ReplayRow): ReplaySummary => ({
  replayId: r.ReplayId,
  start: nanosToIso(r.start),
  end: nanosToIso(r.end),
  chunks: Number(r.chunks),
  sessionId: r.session,
  userId: r.user,
  anonymousId: r.anonymous,
  pageLoad: Number(r.page),
  entryUrl: r.entry,
  device: deviceName(r.agent),
  userAgent: r.agent,
  release: r.release,
  activeMs: Number(r.active),
  errors: Number(r.errors),
  failedRequests: Number(r.failed),
  rageClicks: Number(r.rage),
  deadClicks: Number(r.dead),
  consoleErrors: Number(r.console),
})

const chArray = (items: string[]) =>
  `[${items.map(i => `'${i.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`).join(',')}]`

const logRecord = (r: LogRow): LogRecord => ({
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
})

/** The {@link ObserveStore} on the Benchdog ClickHouse schema. */
export class ClickHouseObserveStore implements ObserveStore, PrivacyStore, SourceMapStore {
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
       WHERE Environment = {env:String} AND ${RANGE}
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

  async rejectCounts(environment: string, range: TimeRange): Promise<RejectCount[]> {
    const rows = await this.client.query<{ name: string; reason: string; count: string }>(
      `SELECT EventName AS name, Reason AS reason, count() AS count
       FROM ${this.db}.bd_event_rejects
       WHERE Environment = {env:String} AND ${RANGE}
       GROUP BY name, reason
       ORDER BY name, reason`,
      { env: environment, ...rangeParams(range) },
    )
    return rows.map(r => ({ name: r.name, reason: r.reason, count: Number(r.count) }))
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
       WHERE Environment = {env:String} AND ${RANGE}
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
    return rows.map(logRecord)
  }

  async recordConsent(entry: ConsentEntry): Promise<void> {
    await this.client.insert('bd_consent_log', [
      {
        Environment: entry.environment,
        At: chTime(entry.at),
        Subject: entry.subject,
        Actor: entry.actor ?? '',
        AnonymousId: entry.anonymousId ?? '',
        Choice: JSON.stringify(entry.choice),
        Gpc: entry.gpc,
        Version: entry.version,
      },
    ])
  }

  async alias(entry: AliasEntry): Promise<void> {
    await this.client.insert('bd_aliases', [
      {
        Environment: entry.environment,
        At: chTime(entry.at),
        AnonymousId: entry.anonymousId,
        Actor: entry.actor,
      },
    ])
  }

  /** The subject, and the ids that an alias links to it (one step each way). */
  private async ids(environment: string, subject: string): Promise<string[]> {
    const rows = await this.client.query<{ AnonymousId: string; Actor: string }>(
      `SELECT AnonymousId, Actor FROM ${this.db}.bd_aliases FINAL
       WHERE Environment = {env:String} AND (AnonymousId = {id:String} OR Actor = {id:String})`,
      { env: environment, id: subject },
    )
    return [...new Set([subject, ...rows.flatMap(r => [r.AnonymousId, r.Actor])])].sort()
  }

  async exportSubject(environment: string, subject: string): Promise<SubjectExport> {
    const ids = await this.ids(environment, subject)
    const params = { env: environment, ids: chArray(ids) }
    const [consent, aliases, events] = await Promise.all([
      this.client.query<{
        At: string
        Subject: string
        Actor: string
        AnonymousId: string
        Choice: string
        Gpc: boolean
        Version: string
      }>(
        `SELECT toString(At) AS At, Subject, Actor, AnonymousId, Choice, Gpc, Version
         FROM ${this.db}.bd_consent_log
         WHERE Environment = {env:String} AND Subject IN {ids:Array(String)} ORDER BY At`,
        params,
      ),
      this.client.query<{ At: string; AnonymousId: string; Actor: string }>(
        `SELECT toString(At) AS At, AnonymousId, Actor FROM ${this.db}.bd_aliases FINAL
         WHERE Environment = {env:String}
           AND (AnonymousId IN {ids:Array(String)} OR Actor IN {ids:Array(String)}) ORDER BY At`,
        params,
      ),
      this.client.query<LogRow>(
        `SELECT toString(toUnixTimestamp64Nano(Timestamp)) AS nanos, TraceId, SpanId, SeverityText,
                SeverityNumber, ServiceName, Body, EventName, LogAttributes, ResourceAttributes
         FROM ${this.db}.bd_events
         WHERE Environment = {env:String}
           AND (ActorId IN {ids:Array(String)} OR AnonymousId IN {ids:Array(String)})
         ORDER BY Timestamp`,
        params,
      ),
    ])
    return {
      subject,
      ids,
      consent: consent.map(c => ({
        environment,
        at: isoTime(c.At),
        subject: c.Subject,
        actor: c.Actor || null,
        anonymousId: c.AnonymousId || null,
        choice: JSON.parse(c.Choice) as ConsentEntry['choice'],
        gpc: c.Gpc,
        version: c.Version,
      })),
      aliases: aliases.map(a => ({
        environment,
        at: isoTime(a.At),
        anonymousId: a.AnonymousId,
        actor: a.Actor,
      })),
      events: events.map(logRecord),
    }
  }

  async deleteSubject(environment: string, subject: string): Promise<void> {
    const ids = await this.ids(environment, subject)
    const params = { env: environment, ids: chArray(ids) }
    const where = (map: string) =>
      `Environment = {env:String} AND (${map}['user.id'] IN {ids:Array(String)} OR ${map}['benchdog.anonymous_id'] IN {ids:Array(String)})`
    for (const [table, map] of [
      ['bd_events', 'LogAttributes'],
      ['bd_event_rejects', 'LogAttributes'],
      ['bd_replays', 'LogAttributes'],
      ['otel_logs', 'LogAttributes'],
      ['otel_traces', 'SpanAttributes'],
    ] as const) {
      await this.client.exec(`DELETE FROM ${this.db}.${table} WHERE ${where(map)}`, params)
    }
    await this.client.exec(
      `DELETE FROM ${this.db}.bd_consent_log WHERE Environment = {env:String} AND Subject IN {ids:Array(String)}`,
      params,
    )
    await this.client.exec(
      `DELETE FROM ${this.db}.bd_aliases WHERE Environment = {env:String}
       AND (AnonymousId IN {ids:Array(String)} OR Actor IN {ids:Array(String)})`,
      params,
    )
  }

  async experimentUnits(environment: string, query: ExperimentQuery): Promise<ExperimentUnit[]> {
    const { metric } = query
    const unit = `if(ActorId != '', ActorId, AnonymousId)`
    const amount =
      metric.aggregate === 'sum' ? `toFloat64OrZero(m.LogAttributes[{property:String}])` : '1'
    const post = `m.Timestamp >= e.t AND m.Timestamp < e.t + toIntervalDay({days:UInt32})`
    const before = `m.Timestamp >= e.t - toIntervalDay({days:UInt32}) AND m.Timestamp < e.t`
    const wrap = (sum: string) =>
      metric.aggregate === 'conversion' ? `toFloat64(${sum} > 0)` : sum
    const rows = await this.client.query<{
      unit: string
      variant: string
      value: number
      pre: number
    }>(
      `WITH e AS (
         SELECT ${unit} AS unit,
                argMin(LogAttributes['feature_flag.result.variant'], Timestamp) AS variant,
                min(Timestamp) AS t
         FROM ${this.db}.bd_events
         WHERE Environment = {env:String} AND EventName = 'feature_flag.evaluation'
           AND LogAttributes['feature_flag.key'] = {flag:String} AND ${unit} != ''
           AND Timestamp < fromUnixTimestamp64Nano({to:Int64})
         GROUP BY unit
         HAVING t >= fromUnixTimestamp64Nano({from:Int64})
       ),
       m AS (
         SELECT ${unit} AS unit, Timestamp, LogAttributes FROM ${this.db}.bd_events
         WHERE Environment = {env:String} AND EventName = {event:String}
       )
       SELECT e.unit AS unit, any(e.variant) AS variant,
              ${wrap(`sumIf(${amount}, ${post})`)} AS value,
              ${wrap(`sumIf(${amount}, ${before})`)} AS pre
       FROM e LEFT JOIN m ON m.unit = e.unit
       GROUP BY e.unit
       ORDER BY e.unit`,
      {
        env: environment,
        flag: query.flag,
        event: metric.event,
        days: metric.windowDays,
        ...rangeParams(query),
        ...(metric.aggregate === 'sum' ? { property: metric.property ?? '' } : {}),
      },
    )
    return rows.map(r => ({
      unit: r.unit,
      variant: r.variant,
      value: Number(r.value),
      pre: Number(r.pre),
    }))
  }

  async issues(environment: string, range: TimeRange): Promise<IssueGroup[]> {
    const where = `Environment = {env:String} AND ${RANGE} AND EventName = ''
         AND LogAttributes['${FINGERPRINT_ATTRIBUTE}'] != ''`
    const params = { env: environment, ...rangeParams(range) }
    const [groups, releases] = await Promise.all([
      this.client.query<{
        fingerprint: string
        type: string
        message: string
        count: string
        first: string
        last: string
      }>(
        `SELECT LogAttributes['${FINGERPRINT_ATTRIBUTE}'] AS fingerprint,
                argMax(LogAttributes['exception.type'], Timestamp) AS type,
                argMax(LogAttributes['exception.message'], Timestamp) AS message,
                count() AS count,
                toString(toUnixTimestamp64Nano(min(Timestamp))) AS first,
                toString(toUnixTimestamp64Nano(max(Timestamp))) AS last
         FROM ${this.db}.otel_logs
         WHERE ${where}
         GROUP BY fingerprint
         ORDER BY max(Timestamp) DESC`,
        params,
      ),
      this.client.query<{ fingerprint: string; release: string; first: string; last: string }>(
        `SELECT LogAttributes['${FINGERPRINT_ATTRIBUTE}'] AS fingerprint,
                ResourceAttributes['service.version'] AS release,
                toString(toUnixTimestamp64Nano(min(Timestamp))) AS first,
                toString(toUnixTimestamp64Nano(max(Timestamp))) AS last
         FROM ${this.db}.otel_logs
         WHERE ${where} AND release != ''
         GROUP BY fingerprint, release
         ORDER BY min(Timestamp)`,
        params,
      ),
    ])
    return groups.map(g => ({
      fingerprint: g.fingerprint,
      type: g.type,
      message: g.message,
      count: Number(g.count),
      firstSeen: nanosToIso(g.first),
      lastSeen: nanosToIso(g.last),
      releases: releases
        .filter(r => r.fingerprint === g.fingerprint)
        .map(r => ({
          release: r.release,
          firstSeen: nanosToIso(r.first),
          lastSeen: nanosToIso(r.last),
        })),
    }))
  }

  async issueEvents(environment: string, query: IssueEventQuery): Promise<LogRecord[]> {
    const rows = await this.client.query<LogRow>(
      `SELECT toString(toUnixTimestamp64Nano(Timestamp)) AS nanos, TraceId, SpanId, SeverityText,
              SeverityNumber, ServiceName, Body, EventName, LogAttributes, ResourceAttributes
       FROM ${this.db}.otel_logs
       WHERE Environment = {env:String} AND ${RANGE} AND EventName = ''
         AND LogAttributes['${FINGERPRINT_ATTRIBUTE}'] = {print:String}
       ORDER BY Timestamp DESC
       LIMIT {limit:UInt32}`,
      { env: environment, ...rangeParams(query), print: query.fingerprint, limit: query.limit },
    )
    return rows.map(logRecord)
  }

  async searchTraces(environment: string, query: TraceQuery): Promise<TraceSummary[]> {
    const filters = [
      query.service === undefined ? '' : 'AND ServiceName = {service:String}',
      query.name === undefined
        ? ''
        : 'AND positionCaseInsensitiveUTF8(SpanName, {name:String}) > 0',
      query.errors ? "AND StatusCode = 'Error'" : '',
      query.minDurationNs === undefined ? '' : 'AND Duration >= {min:UInt64}',
    ].join(' ')
    const rows = await this.client.query<{
      TraceId: string
      start: string
      duration: string
      root: string
      service: string
      spans: string
      errors: string
    }>(
      `WITH matched AS (
         SELECT TraceId, min(Timestamp) AS t FROM ${this.db}.otel_traces
         WHERE Environment = {env:String} AND ${RANGE} ${filters}
         GROUP BY TraceId ORDER BY t DESC LIMIT {limit:UInt32}
       )
       SELECT TraceId,
              toString(min(toUnixTimestamp64Nano(Timestamp))) AS start,
              toString(max(toUnixTimestamp64Nano(Timestamp) + Duration) - min(toUnixTimestamp64Nano(Timestamp))) AS duration,
              if(countIf(ParentSpanId = '') > 0, argMinIf(SpanName, Timestamp, ParentSpanId = ''), argMin(SpanName, Timestamp)) AS root,
              if(countIf(ParentSpanId = '') > 0, argMinIf(ServiceName, Timestamp, ParentSpanId = ''), argMin(ServiceName, Timestamp)) AS service,
              count() AS spans,
              countIf(StatusCode = 'Error') AS errors
       FROM ${this.db}.otel_traces
       WHERE Environment = {env:String} AND ${RANGE} AND TraceId IN (SELECT TraceId FROM matched)
       GROUP BY TraceId
       ORDER BY min(Timestamp) DESC`,
      {
        env: environment,
        ...rangeParams(query),
        limit: query.limit,
        ...(query.service === undefined ? {} : { service: query.service }),
        ...(query.name === undefined ? {} : { name: query.name }),
        ...(query.minDurationNs === undefined ? {} : { min: query.minDurationNs }),
      },
    )
    return rows.map(r => ({
      traceId: r.TraceId,
      start: nanosToIso(r.start),
      durationNs: Number(r.duration),
      rootName: r.root,
      rootService: r.service,
      spanCount: Number(r.spans),
      errorCount: Number(r.errors),
    }))
  }

  async aiUsage(environment: string, range: TimeRange): Promise<AiModelUsage[]> {
    const a = (key: string) => `SpanAttributes['${key}']`
    const rows = await this.client.query<{
      provider: string
      model: string
      calls: string
      errors: string
      input: string
      output: string
      cost: number
      mean: number
    }>(
      `SELECT if(${a('gen_ai.provider.name')} != '', ${a('gen_ai.provider.name')}, ${a('gen_ai.system')}) AS provider,
              if(${a('gen_ai.response.model')} != '', ${a('gen_ai.response.model')}, ${a('gen_ai.request.model')}) AS model,
              count() AS calls,
              countIf(StatusCode = 'Error') AS errors,
              sum(toUInt64OrZero(${a('gen_ai.usage.input_tokens')})) AS input,
              sum(toUInt64OrZero(${a('gen_ai.usage.output_tokens')})) AS output,
              sum(toFloat64OrZero(${a('benchdog.gen_ai.cost_usd')})) AS cost,
              avg(Duration) AS mean
       FROM ${this.db}.otel_traces
       WHERE Environment = {env:String} AND ${RANGE}
         AND (${a('gen_ai.operation.name')} != '' OR ${a('gen_ai.request.model')} != '')
       GROUP BY provider, model
       ORDER BY calls DESC, model`,
      { env: environment, ...rangeParams(range) },
    )
    return rows.map(r => ({
      provider: r.provider,
      model: r.model,
      calls: Number(r.calls),
      errors: Number(r.errors),
      inputTokens: Number(r.input),
      outputTokens: Number(r.output),
      costUsd: Number(r.cost),
      meanDurationNs: Number(r.mean),
    }))
  }

  async replays(environment: string, query: ReplayQuery): Promise<ReplayList> {
    const params = {
      env: environment,
      ...rangeParams(query),
      q: query.q ?? '',
      min: query.minDurationMs ?? 0,
    }
    // Only the summary columns: no Body and no LogAttributes (NFR-5 of the replay PRD).
    const having = [
      query.q
        ? `(positionCaseInsensitiveUTF8(ReplayId, {q:String}) > 0 OR positionCaseInsensitiveUTF8(user, {q:String}) > 0
            OR positionCaseInsensitiveUTF8(anonymous, {q:String}) > 0 OR positionCaseInsensitiveUTF8(entry, {q:String}) > 0)`
        : '',
      ...(query.signals ?? []).map(signal => `${REPLAY_SIGNAL_COLUMNS[signal]} > 0`),
      query.minDurationMs === undefined
        ? ''
        : `(max(Timestamp) - min(Timestamp)) * 1000 >= {min:UInt64}`,
    ].filter(Boolean)
    const rows = await this.client.query<ReplayRow>(
      `SELECT ${REPLAY_SUMMARY}
       FROM ${this.db}.bd_replays
       WHERE Environment = {env:String} AND ${RANGE}
       GROUP BY ReplayId
       ${having.length ? `HAVING ${having.join(' AND ')}` : ''}
       ORDER BY min(Timestamp) DESC`,
      params,
    )
    const [count] = await this.client.query<{ n: string; s: string }>(
      `SELECT uniqExact(ReplayId) AS n,
              uniqExact(if(SessionId != '', SessionId, concat('replay:', ReplayId))) AS s
       FROM ${this.db}.bd_replays
       WHERE Environment = {env:String} AND ${RANGE}`,
      params,
    )
    return {
      replays: rows.map(replaySummary),
      total: Number(count?.n ?? 0),
      sessions: Number(count?.s ?? 0),
    }
  }

  async replayMeta(environment: string, replayId: string): Promise<ReplayMeta | null> {
    const [row] = await this.client.query<ReplayRow>(
      `SELECT ${REPLAY_SUMMARY} FROM ${this.db}.bd_replays
       WHERE Environment = {env:String} AND ReplayId = {replay:String}
       GROUP BY ReplayId`,
      { env: environment, replay: replayId },
    )
    if (!row) return null
    const replay = replaySummary(row)
    const loads = replay.sessionId
      ? await this.client.query<{ ReplayId: string; page: string; entry: string }>(
          `SELECT ReplayId, max(PageLoad) AS page, argMinIf(EntryUrl, Timestamp, EntryUrl != '') AS entry
           FROM ${this.db}.bd_replays
           WHERE Environment = {env:String} AND SessionId = {session:String}
           GROUP BY ReplayId
           ORDER BY page, ReplayId`,
          { env: environment, session: replay.sessionId },
        )
      : []
    return {
      sessionId: replay.sessionId,
      pageLoad: replay.pageLoad,
      pageLoads: loads.map(l => ({
        replayId: l.ReplayId,
        pageLoad: Number(l.page),
        entryUrl: l.entry,
      })),
      userId: replay.userId,
      anonymousId: replay.anonymousId,
      device: replay.device,
      userAgent: replay.userAgent,
      release: replay.release,
    }
  }

  async replayErrors(environment: string, query: ReplayErrorQuery): Promise<LogRecord[]> {
    const rows = await this.client.query<LogRow>(
      `SELECT toString(toUnixTimestamp64Nano(Timestamp)) AS nanos, TraceId, SpanId, SeverityText,
              SeverityNumber, ServiceName, Body, EventName, LogAttributes, ResourceAttributes
       FROM ${this.db}.otel_logs
       WHERE Environment = {env:String} AND ${RANGE} AND EventName = ''
         AND LogAttributes['${REPLAY_ID_ATTRIBUTE}'] = {replay:String}
         AND LogAttributes['${FINGERPRINT_ATTRIBUTE}'] != ''
       ORDER BY Timestamp`,
      { env: environment, ...rangeParams(query), replay: query.replayId },
    )
    return rows.map(logRecord)
  }

  async replayTraces(environment: string, query: ReplayErrorQuery): Promise<string[]> {
    const rows = await this.client.query<{ TraceId: string }>(
      `SELECT DISTINCT TraceId FROM ${this.db}.otel_traces
       WHERE Environment = {env:String} AND ${RANGE}
         AND SpanAttributes['${REPLAY_ID_ATTRIBUTE}'] = {replay:String}
       ORDER BY TraceId`,
      { env: environment, ...rangeParams(query), replay: query.replayId },
    )
    return rows.map(r => r.TraceId)
  }

  async replayChunks(environment: string, replayId: string): Promise<ReplayChunk[]> {
    const rows = await this.client.query<{ Seq: number; nanos: string; Body: string }>(
      `SELECT Seq, toString(toUnixTimestamp64Nano(Timestamp)) AS nanos, Body
       FROM ${this.db}.bd_replays
       WHERE Environment = {env:String} AND ReplayId = {replay:String}
       ORDER BY Seq`,
      { env: environment, replay: replayId },
    )
    return rows.map(r => ({ seq: Number(r.Seq), timestamp: nanosToIso(r.nanos), events: r.Body }))
  }

  async alertMetric(
    environment: string,
    range: TimeRange,
    metric: AlertMetric,
  ): Promise<number | null> {
    const params = { env: environment, ...rangeParams(range) }
    if (metric.kind === 'errors') {
      const [row] = await this.client.query<{ n: string }>(
        `SELECT count() AS n FROM ${this.db}.otel_logs
         WHERE Environment = {env:String} AND ${RANGE} AND EventName = ''
           AND LogAttributes['${FINGERPRINT_ATTRIBUTE}'] != ''`,
        params,
      )
      return Number(row?.n ?? 0)
    }
    // The nearest rank: the value at place ceil(q * n) of the sorted values (arrays are 1-based).
    const rank = (values: string, q: number) =>
      `if(count() = 0, NULL, arraySort(groupArray(${values}))[toUInt64(greatest(ceil(${q} * count()), 1))])`
    const [row] =
      metric.kind === 'vital'
        ? await this.client.query<{ v: number | null }>(
            `SELECT ${rank("toFloat64OrZero(LogAttributes['web_vital.value'])", 0.75)} AS v
             FROM ${this.db}.otel_logs
             WHERE Environment = {env:String} AND ${RANGE} AND EventName = ''
               AND LogAttributes['benchdog.kind'] = 'web_vital'
               AND LogAttributes['web_vital.name'] = {name:String}`,
            { ...params, name: metric.name },
          )
        : await this.client.query<{ v: number | null }>(
            `SELECT ${rank('Duration / 1e6', 0.95)} AS v
             FROM ${this.db}.otel_traces
             WHERE Environment = {env:String} AND ${RANGE}
               ${metric.span === undefined ? '' : 'AND SpanName = {span:String}'}`,
            { ...params, ...(metric.span === undefined ? {} : { span: metric.span }) },
          )
    return row?.v === null || row?.v === undefined ? null : Number(row.v)
  }

  async putSourceMap(environment: string, map: SourceMap): Promise<void> {
    await this.client.insert('bd_sourcemaps', [
      {
        Environment: environment,
        Release: map.release,
        File: map.file,
        Map: map.map,
        UploadedAt: chTime(map.uploadedAt),
      },
    ])
  }

  async sourceMaps(environment: string, release: string): Promise<SourceMap[]> {
    const rows = await this.client.query<{ File: string; Map: string; at: string }>(
      `SELECT File, Map, toString(UploadedAt) AS at FROM ${this.db}.bd_sourcemaps FINAL
       WHERE Environment = {env:String} AND Release = {release:String}
       ORDER BY File`,
      { env: environment, release },
    )
    return rows.map(r => ({ release, file: r.File, map: r.Map, uploadedAt: isoTime(r.at) }))
  }

  async sourceMapReleases(environment: string): Promise<SourceMapRelease[]> {
    const rows = await this.client.query<{ Release: string; files: string[]; at: string }>(
      `SELECT Release, groupArray(File) AS files, toString(max(UploadedAt)) AS at
       FROM ${this.db}.bd_sourcemaps FINAL
       WHERE Environment = {env:String}
       GROUP BY Release
       ORDER BY max(UploadedAt) DESC`,
      { env: environment },
    )
    return rows.map(r => ({ release: r.Release, files: r.files, uploadedAt: isoTime(r.at) }))
  }
}

/**
 * The {@link ObserveConfigStore} in ClickHouse: `bd_config` and `bd_config_audit`.
 * shortcut: two writers at the same time can give two entries the same `seq`, because ClickHouse
 * has no transactions. Upgrade with a Keeper lock, or keep the config in the flag store database.
 */
export class ClickHouseObserveConfigStore implements ObserveConfigStore {
  readonly client: ClickHouseClient

  constructor(options: ClickHouseOptions | ClickHouseClient) {
    this.client = options instanceof ClickHouseClient ? options : new ClickHouseClient(options)
  }

  async load(environment: string): Promise<ObserveConfig> {
    const rows = await this.client.query<{ Kind: string; Value: string }>(
      `SELECT Kind, Value FROM ${this.client.database}.bd_config FINAL WHERE Environment = {env:String}`,
      { env: environment },
    )
    const config: ObserveConfig = {
      rules: {},
      events: null,
      experiments: [],
      issues: [],
      alerts: { rules: [], channels: [], active: {} },
      releases: [],
    }
    for (const row of rows) {
      if (row.Kind === 'experiments') {
        config.experiments = JSON.parse(row.Value) as ObserveConfig['experiments']
      }
      if (row.Kind === 'issues') config.issues = JSON.parse(row.Value) as ObserveConfig['issues']
      if (row.Kind === 'alerts') config.alerts = JSON.parse(row.Value) as ObserveConfig['alerts']
      if (row.Kind === 'rules') config.rules = JSON.parse(row.Value) as ObserveConfig['rules']
      if (row.Kind === 'events') config.events = JSON.parse(row.Value) as ObserveConfig['events']
      if (row.Kind === 'releases') {
        config.releases = JSON.parse(row.Value) as ObserveConfig['releases']
      }
    }
    return config
  }

  async write(
    environment: string,
    change: ObserveConfigChange,
    audit: AuditInput,
  ): Promise<ObserveAuditEntry> {
    const [config, [last]] = await Promise.all([
      this.load(environment),
      this.client.query<{ seq: string }>(
        `SELECT max(Seq) AS seq FROM ${this.client.database}.bd_config_audit WHERE Environment = {env:String}`,
        { env: environment },
      ),
    ])
    const entry = observeAuditEntry(environment, config, change, audit, Number(last?.seq ?? 0) + 1)
    const next = applyObserveChange(config, change)
    await this.client.insert('bd_config_audit', [
      { Environment: environment, Seq: entry.seq, Entry: JSON.stringify(entry) },
    ])
    if (change.kind !== 'subjectDeleted' && change.kind !== 'sourceMap') {
      const [kind, value] =
        change.kind === 'rules'
          ? ['rules', next.rules]
          : change.kind === 'events'
            ? ['events', next.events]
            : change.kind === 'issue'
              ? ['issues', next.issues]
              : change.kind === 'experiment'
                ? ['experiments', next.experiments]
                : change.kind === 'release'
                  ? ['releases', next.releases]
                  : ['alerts', next.alerts]
      await this.client.insert('bd_config', [
        { Environment: environment, Kind: kind, Value: JSON.stringify(value), Version: entry.seq },
      ])
    }
    return entry
  }

  async auditLog(environment: string): Promise<ObserveAuditEntry[]> {
    const rows = await this.client.query<{ Entry: string }>(
      `SELECT Entry FROM ${this.client.database}.bd_config_audit WHERE Environment = {env:String} ORDER BY Seq`,
      { env: environment },
    )
    return rows.map(r => JSON.parse(r.Entry) as ObserveAuditEntry)
  }
}
