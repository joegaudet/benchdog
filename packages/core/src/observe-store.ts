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
}
