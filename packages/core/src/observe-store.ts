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

/**
 * The event name of a chunk of a session replay. Its body is a JSON array of rrweb events, and
 * its attributes have {@link REPLAY_ID_ATTRIBUTE} and `benchdog.replay.seq`. The Collector sends
 * the chunks to their own table (`bd_replays`), not to the events.
 */
export const REPLAY_EVENT = 'benchdog.replay'

/** The attribute with the id of the replay: on each chunk, and on the spans and errors of it. */
export const REPLAY_ID_ATTRIBUTE = 'benchdog.replay.id'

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

/** The log attribute that puts an error record in an issue (OBSERVE.md section 6). */
export const FINGERPRINT_ATTRIBUTE = 'benchdog.fingerprint'

/** One release (`service.version`) of an issue: its first and its last error record. */
export interface IssueRelease {
  release: string
  firstSeen: string
  lastSeen: string
}

/**
 * One issue: the error records with the same fingerprint (OBSERVE.md section 6). An error record
 * is a log record with the attribute {@link FINGERPRINT_ATTRIBUTE}.
 */
export interface IssueGroup {
  fingerprint: string
  /** `exception.type` of the newest record. */
  type: string
  /** `exception.message` of the newest record. */
  message: string
  count: number
  firstSeen: string
  lastSeen: string
  /** The releases of the records, oldest first. A record with no release is in no release. */
  releases: IssueRelease[]
}

/** The query of {@link ObserveStore.issueEvents}. */
export interface IssueEventQuery extends TimeRange {
  fingerprint: string
  /** 1 through 100. */
  limit: number
}

/** The query of {@link ObserveStore.searchTraces}. A trace matches when one of its spans does. */
export interface TraceQuery extends TimeRange {
  /** `service.name` of the span. */
  service?: string
  /** Text that the span name must contain, in any letter case. */
  name?: string
  /** Only spans with the status `Error`. */
  errors?: boolean
  /** Only spans of this duration or longer, in nanoseconds. */
  minDurationNs?: number
  /** 1 through 200. */
  limit: number
}

/** One trace that a search found. */
export interface TraceSummary {
  traceId: string
  /** The start of the first span in the range. */
  start: string
  /** From the start of the first span to the end of the last span, in nanoseconds. */
  durationNs: number
  /** The span with no parent, else the first span. */
  rootName: string
  rootService: string
  spanCount: number
  errorCount: number
}

/** The AI spans (OTel GenAI conventions) of one provider and model. */
export interface AiModelUsage {
  /** `gen_ai.provider.name`, else `gen_ai.system`. */
  provider: string
  /** `gen_ai.response.model`, else `gen_ai.request.model`. */
  model: string
  calls: number
  errors: number
  /** The sum of `gen_ai.usage.input_tokens`. */
  inputTokens: number
  /** The sum of `gen_ai.usage.output_tokens`. */
  outputTokens: number
  /** The sum of `benchdog.gen_ai.cost_usd`. */
  costUsd: number
  /** The mean duration, in nanoseconds. */
  meanDurationNs: number
}

/** One session replay: its chunks in the range. */
export interface ReplaySummary {
  replayId: string
  /** The time of the first and of the last chunk. */
  start: string
  end: string
  chunks: number
  /** `session.id`, `user.id` and `benchdog.anonymous_id` of the first chunk, or `''`. */
  sessionId: string
  userId: string
  anonymousId: string
  /** The page load number in the session (`benchdog.replay.page`), or 0 for an older SDK. */
  pageLoad: number
  /** The URL of the page when the replay started (`benchdog.replay.url`), or `''`. */
  entryUrl: string
  /** The browser and OS (`Chrome 131 · macOS`), from `user_agent.original`, or `''`. */
  device: string
  /** `user_agent.original` of the first chunk that has it, or `''`. */
  userAgent: string
  /** `service.version` of the first chunk, or `''`. */
  release: string
  /** The sums of the summary attributes of the chunks (OBSERVE.md section 8.2). */
  activeMs: number
  errors: number
  failedRequests: number
  rageClicks: number
  deadClicks: number
  consoleErrors: number
}

/** A signal that the replay list filters on: an error, a failed request, a rage or dead click. */
export type ReplaySignal = 'error' | 'failed' | 'rage' | 'dead'

/** The query of the replay list. Each filter that is given must hold (AND). */
export interface ReplayQuery extends TimeRange {
  /** Text in the replay id, the user id, the anonymous id or the entry URL, in any case. */
  q?: string
  /** Only the replays with each of these signals. */
  signals?: ReplaySignal[]
  /** Only the replays with a duration (first to last chunk) of this many ms or more. */
  minDurationMs?: number
}

/** The replays that match a query, and the number of replays and sessions in the range. */
export interface ReplayList {
  replays: ReplaySummary[]
  total: number
  /** The sessions in the range, before the filters. A replay with no session id is one. */
  sessions: number
}

/** One page load of a session, for the previous and next buttons of the replay page. */
export interface ReplayPageLoad {
  replayId: string
  pageLoad: number
  entryUrl: string
}

/** The metadata of one replay, from the summary columns of its chunks. */
export interface ReplayMeta {
  sessionId: string
  pageLoad: number
  /** The replays of the same session, by page load. `[]` with no session id. */
  pageLoads: ReplayPageLoad[]
  userId: string
  anonymousId: string
  device: string
  userAgent: string
  release: string
}

/** The error records of one replay in a time range. */
export interface ReplayErrorQuery extends TimeRange {
  replayId: string
}

/** One chunk of a replay. */
export interface ReplayChunk {
  seq: number
  timestamp: string
  /** The JSON array of rrweb events. */
  events: string
}

/** A metric of an alert condition, over a time range. */
export type AlertMetric =
  /** The number of error records (the records of the issues). */
  | { kind: 'errors' }
  /** The p95 duration of the spans, in milliseconds. With `span`, only the spans of that name. */
  | { kind: 'latency'; span?: string }
  /** The p75 of a web vital of the RUM (`web_vital.value`). */
  | { kind: 'vital'; name: 'LCP' | 'CLS' | 'INP' }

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
  /** The issues with an error record in the range, the newest `lastSeen` first. */
  issues(environment: string, range: TimeRange): Promise<IssueGroup[]>
  /** The error records of one issue, newest first. */
  issueEvents(environment: string, query: IssueEventQuery): Promise<LogRecord[]>
  /** The traces with a span that matches, the newest start first. */
  searchTraces(environment: string, query: TraceQuery): Promise<TraceSummary[]>
  /**
   * The AI spans in the range, for each provider and model, the most calls first. An AI span has
   * `gen_ai.operation.name` or `gen_ai.request.model`.
   */
  aiUsage(environment: string, range: TimeRange): Promise<AiModelUsage[]>
  /**
   * The replays with a chunk in the range that match the query, the newest start first, and the
   * number of replays in the range. It reads only the summary columns, not the chunk bodies.
   */
  replays(environment: string, query: ReplayQuery): Promise<ReplayList>
  /** The metadata of one replay, or `null` for an unknown replay. */
  replayMeta(environment: string, replayId: string): Promise<ReplayMeta | null>
  /**
   * The error records (with a fingerprint) that have the replay id, in the range, oldest first.
   */
  replayErrors(environment: string, query: ReplayErrorQuery): Promise<LogRecord[]>
  /**
   * The ids of the traces with a span that has the replay id, in the range, sorted. A trace that
   * the sampler or the retention did not keep is not there.
   */
  replayTraces(environment: string, query: ReplayErrorQuery): Promise<string[]>
  /** The chunks of one replay, in `seq` order. An unknown replay gives `[]`. */
  replayChunks(environment: string, replayId: string): Promise<ReplayChunk[]>
  /**
   * The value of an alert metric in the range, or `null` when there is no data (a quantile of
   * no values). A quantile is the nearest rank: the value at place `ceil(q * n)` (from 1) of the
   * sorted values.
   */
  alertMetric(environment: string, range: TimeRange, metric: AlertMetric): Promise<number | null>
}

/** A source map of one file of a release. */
export interface SourceMap {
  release: string
  /**
   * The path of the minified file, with no scheme and host (`assets/app-3f9a2c1d.js`). A stack
   * frame uses the map when its file path ends with this path.
   */
  file: string
  /** The source map JSON. */
  map: string
  uploadedAt: string
}

/** A release that has source maps. */
export interface SourceMapRelease {
  release: string
  files: string[]
  /** The time of the last upload. */
  uploadedAt: string
}

/** Where the source maps of each release are kept (`benchdog sourcemaps upload`). */
export interface SourceMapStore {
  /** Adds a source map, or replaces the one of the same release and file. */
  putSourceMap(environment: string, map: SourceMap): Promise<void>
  /** The source maps of a release. */
  sourceMaps(environment: string, release: string): Promise<SourceMap[]>
  /** The releases with source maps, the newest upload first. */
  sourceMapReleases(environment: string): Promise<SourceMapRelease[]>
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
