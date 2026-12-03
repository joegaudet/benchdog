/**
 * The read side of Benchdog Observe. `@benchdog-ts/observe` has a ClickHouse store and a memory
 * store. The admin API serves the query routes from a store of this type.
 *
 * The environment is the resource attribute `deployment.environment.name` of each record. Thus
 * one Collector and one database hold the data of all environments, and the roles of the flag
 * routes apply to the query routes.
 */

/** A time range. Each time is an ISO 8601 string. `from` is in the range, `to` is not. */
export interface TimeRange {
  from: string
  to: string
}

/** One span, as the query routes give it. */
export interface SpanRecord {
  /** The start time, ISO 8601 with nanoseconds. */
  timestamp: string
  traceId: string
  spanId: string
  parentSpanId: string
  name: string
  kind: string
  serviceName: string
  /** The duration in nanoseconds. */
  durationNs: number
  /** `Unset`, `Ok` or `Error`. */
  statusCode: string
  statusMessage: string
  attributes: Record<string, string>
  resource: Record<string, string>
}

/** One log record, as the query routes give it. An event is a log record with an event name. */
export interface LogRecord {
  timestamp: string
  traceId: string
  spanId: string
  severityText: string
  severityNumber: number
  serviceName: string
  body: string
  eventName: string
  attributes: Record<string, string>
  resource: Record<string, string>
}

/** The count of one event name in one time bucket. */
export interface EventCount {
  name: string
  /** The start of the bucket, ISO 8601. */
  bucket: string
  count: number
}

/** The count of the rejected events of one name and reason (OBSERVE.md section 8.1). */
export interface RejectCount {
  name: string
  /** `<code> <path>`, for example `REQUIRED /total`. */
  reason: string
  count: number
}

/** The log attribute that the Collector sets on a rejected event. */
export const REJECT_ATTRIBUTE = 'benchdog.reject'

/** The query of {@link ObserveStore.eventCounts}. */
export interface EventCountQuery extends TimeRange {
  interval: 'hour' | 'day'
  /** Only this event name. */
  name?: string
}

/** The query of {@link ObserveStore.logs}. */
export interface LogQuery extends TimeRange {
  /** Text that the body must contain, in any letter case. */
  q?: string
  traceId?: string
  /** 1 through 500. */
  limit: number
}

/** The data that the query routes read. */
export interface ObserveStore {
  /** Event counts for each name and bucket, sorted by bucket and then by name. */
  eventCounts(environment: string, query: EventCountQuery): Promise<EventCount[]>
  /** The rejected events, counted by name and reason, sorted by name and then by reason. */
  rejectCounts(environment: string, range: TimeRange): Promise<RejectCount[]>
  /** The spans of one trace, sorted by start time. An unknown trace gives `[]`. */
  trace(environment: string, traceId: string): Promise<SpanRecord[]>
  /** Log records (not events), newest first. */
  logs(environment: string, query: LogQuery): Promise<LogRecord[]>
  /** The units of an experiment: each one exposed to the flag in the range, sorted by unit. */
  experimentUnits(environment: string, query: ExperimentQuery): Promise<ExperimentUnit[]>
}

/** One consent choice, as the consent log keeps it (OBSERVE.md section 3). */
export interface ConsentEntry {
  environment: string
  at: string
  /** The actor id, else the anonymous id, else `''` (the cookieless mode). */
  subject: string
  actor: string | null
  anonymousId: string | null
  choice: { analytics?: boolean; replay?: boolean; marketing?: boolean } | null
  gpc: boolean
  /** The version of the consent settings that the user saw. */
  version: string
}

/** An alias: `identify()` says that an anonymous id is an actor. */
export interface AliasEntry {
  environment: string
  at: string
  anonymousId: string
  actor: string
}

/** All that Observe keeps about one person, for a GDPR or CCPA request. */
export interface SubjectExport {
  subject: string
  /** The subject, and the ids that an alias links to it. */
  ids: string[]
  consent: ConsentEntry[]
  aliases: AliasEntry[]
  events: LogRecord[]
}

/** The consent log, the aliases, and export and delete for each person. */
export interface PrivacyStore {
  recordConsent(entry: ConsentEntry): Promise<void>
  alias(entry: AliasEntry): Promise<void>
  exportSubject(environment: string, subject: string): Promise<SubjectExport>
  /** Deletes the events, logs, spans, aliases and consent entries of the subject and its ids. */
  deleteSubject(environment: string, subject: string): Promise<void>
}

/** A metric of an experiment (OBSERVE.md section 10): an aggregate of one event for each unit. */
export interface Metric {
  id: string
  /** The event name. */
  event: string
  /** `count` of events, `sum` of a number property, or `conversion` (1 when there is an event). */
  aggregate: 'count' | 'sum' | 'conversion'
  /** The property for `sum`. */
  property?: string
  /** The days after the exposure that count. The same days before it give the CUPED covariate. */
  windowDays: number
  /** The good direction of the metric. */
  direction: 'increase' | 'decrease'
}

/** An experiment: a variant flag, a primary metric, guardrail metrics and a minimum effect. */
export interface Experiment {
  key: string
  flag: string
  /** The control variation. */
  control: string
  /** The variations that the experiment compares with the control. */
  treatments: string[]
  /** The planned share of each variation, for the sample ratio check. Default: equal. */
  weights?: Record<string, number>
  primary: Metric
  guardrails: Metric[]
  /** The smallest absolute effect on the primary metric that matters. */
  minimumEffect: number
  /** Default 0.05. */
  alpha?: number
  status: 'draft' | 'running' | 'stopped'
  startedAt?: string
  /** Why the experiment stopped, for example a guardrail. */
  stoppedReason?: string
}

/** The query of {@link ObserveStore.experimentUnits}. */
export interface ExperimentQuery extends TimeRange {
  flag: string
  metric: Metric
}

/**
 * One unit (an actor id, else an anonymous id) of an experiment: its first variation, and the
 * metric after the exposure (`value`) and before it (`pre`).
 */
export interface ExperimentUnit {
  unit: string
  variant: string
  value: number
  pre: number
}
