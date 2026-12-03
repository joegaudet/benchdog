import { REJECT_ATTRIBUTE } from '@benchdog-ts/core'
import type {
  EventCount,
  EventCountQuery,
  LogQuery,
  LogRecord,
  ObserveStore,
  RejectCount,
  SpanRecord,
  TimeRange,
} from '@benchdog-ts/core'

import {
  ENVIRONMENT_ATTRIBUTE,
  SPAN_KINDS,
  STATUS_CODES,
  isoToNanos,
  nanosToIso,
  otlpAttributes,
  otlpString,
} from './otlp.js'
import type { OtlpLogsRequest, OtlpTracesRequest } from './otlp.js'

interface Row<T> {
  environment: string
  nanos: bigint
  record: T
}

const inRange = (nanos: bigint, query: { from: string; to: string }) =>
  nanos >= isoToNanos(query.from) && nanos < isoToNanos(query.to)

const HOUR = 3_600_000
const DAY = 24 * HOUR

/**
 * An {@link ObserveStore} in memory, for tests, demos and the guide. It takes OTLP JSON, as the
 * Collector does. It does not redact or sample: the SDKs and the Collector do that.
 */
export class MemoryObserveStore implements ObserveStore {
  private readonly spans: Row<SpanRecord>[] = []
  private readonly logRecords: Row<LogRecord>[] = []
  private readonly rejects: Row<LogRecord>[] = []

  /** Adds the log records of an OTLP logs request. */
  ingestLogs(request: OtlpLogsRequest): void {
    for (const { resource, scopeLogs } of request.resourceLogs) {
      const resourceMap = otlpAttributes(resource?.attributes)
      for (const { logRecords } of scopeLogs ?? []) {
        for (const log of logRecords ?? []) {
          const nanos = BigInt(log.timeUnixNano ?? log.observedTimeUnixNano ?? 0)
          const attributes = otlpAttributes(log.attributes)
          // The Collector sends a rejected event to its own table.
          const table =
            log.eventName && attributes[REJECT_ATTRIBUTE] ? this.rejects : this.logRecords
          table.push({
            environment: resourceMap[ENVIRONMENT_ATTRIBUTE] ?? '',
            nanos,
            record: {
              timestamp: nanosToIso(nanos),
              traceId: log.traceId ?? '',
              spanId: log.spanId ?? '',
              severityText: log.severityText ?? '',
              severityNumber: log.severityNumber ?? 0,
              serviceName: resourceMap['service.name'] ?? '',
              body: otlpString(log.body),
              eventName: log.eventName ?? '',
              attributes,
              resource: resourceMap,
            },
          })
        }
      }
    }
  }

  /** Adds the spans of an OTLP traces request. */
  ingestTraces(request: OtlpTracesRequest): void {
    for (const { resource, scopeSpans } of request.resourceSpans) {
      const resourceMap = otlpAttributes(resource?.attributes)
      for (const { spans } of scopeSpans ?? []) {
        for (const span of spans ?? []) {
          const start = BigInt(span.startTimeUnixNano)
          this.spans.push({
            environment: resourceMap[ENVIRONMENT_ATTRIBUTE] ?? '',
            nanos: start,
            record: {
              timestamp: nanosToIso(start),
              traceId: span.traceId,
              spanId: span.spanId,
              parentSpanId: span.parentSpanId ?? '',
              name: span.name,
              kind: SPAN_KINDS[span.kind ?? 0] ?? 'Unspecified',
              serviceName: resourceMap['service.name'] ?? '',
              durationNs: Number(BigInt(span.endTimeUnixNano) - start),
              statusCode: STATUS_CODES[span.status?.code ?? 0] ?? 'Unset',
              statusMessage: span.status?.message ?? '',
              attributes: otlpAttributes(span.attributes),
              resource: resourceMap,
            },
          })
        }
      }
    }
  }

  async eventCounts(environment: string, query: EventCountQuery): Promise<EventCount[]> {
    const size = query.interval === 'hour' ? HOUR : DAY
    const counts = new Map<string, EventCount>()
    for (const { environment: env, nanos, record } of this.logRecords) {
      if (env !== environment || !record.eventName || !inRange(nanos, query)) continue
      if (query.name !== undefined && record.eventName !== query.name) continue
      const ms = Number(nanos / 1_000_000n)
      const bucket = new Date(ms - (ms % size)).toISOString()
      const key = `${bucket} ${record.eventName}`
      const count = counts.get(key) ?? { name: record.eventName, bucket, count: 0 }
      count.count += 1
      counts.set(key, count)
    }
    return [...counts.values()].sort((a, b) =>
      a.bucket === b.bucket ? (a.name < b.name ? -1 : 1) : a.bucket < b.bucket ? -1 : 1,
    )
  }

  async rejectCounts(environment: string, range: TimeRange): Promise<RejectCount[]> {
    const counts = new Map<string, RejectCount>()
    for (const { environment: env, nanos, record } of this.rejects) {
      if (env !== environment || !inRange(nanos, range)) continue
      const reason = record.attributes[REJECT_ATTRIBUTE]!
      const key = `${record.eventName}\n${reason}`
      const count = counts.get(key) ?? { name: record.eventName, reason, count: 0 }
      count.count += 1
      counts.set(key, count)
    }
    return [...counts.values()].sort((a, b) =>
      a.name === b.name ? (a.reason < b.reason ? -1 : 1) : a.name < b.name ? -1 : 1,
    )
  }

  async trace(environment: string, traceId: string): Promise<SpanRecord[]> {
    return this.spans
      .filter(row => row.environment === environment && row.record.traceId === traceId)
      .sort((a, b) => (a.nanos < b.nanos ? -1 : a.nanos > b.nanos ? 1 : 0))
      .map(row => row.record)
  }

  async logs(environment: string, query: LogQuery): Promise<LogRecord[]> {
    const text = query.q?.toLowerCase()
    return this.logRecords
      .filter(
        ({ environment: env, nanos, record }) =>
          env === environment &&
          !record.eventName &&
          inRange(nanos, query) &&
          (text === undefined || record.body.toLowerCase().includes(text)) &&
          (query.traceId === undefined || record.traceId === query.traceId),
      )
      .sort((a, b) => (a.nanos > b.nanos ? -1 : a.nanos < b.nanos ? 1 : 0))
      .slice(0, query.limit)
      .map(row => row.record)
  }
}
