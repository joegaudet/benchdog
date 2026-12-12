import { DETECTORS, MASK } from '@benchdog-ts/core'
import { REJECT_ATTRIBUTE, REPLAY_EVENT } from '@benchdog-ts/core'
import type { Detector, EventSchema, EventType, EventsFile, ObserveRules } from '@benchdog-ts/core'
import { stringify } from 'yaml'

/** Options for {@link collectorConfig}. */
export interface CollectorOptions {
  /** The ClickHouse native endpoint, for example `tcp://clickhouse:9000`. */
  clickhouse: { endpoint: string; database?: string; username?: string; password?: string }
  /** The Observe rules. The Collector applies the redaction rules again (OBSERVE.md 4). */
  rules?: ObserveRules
  /** The events file. The Collector sends the events that fail it to `bd_event_rejects`. */
  events?: EventsFile | null
  sampling?: {
    /** The percentage of the other traces that the Collector keeps. Default 10. */
    keepPercent?: number
    /** A trace with a span this slow (or slower) is kept. Default 2000. */
    slowMs?: number
  }
  /**
   * An extra sink for the log records (not the events, rejects or replays). ClickHouse stays the
   * store that the dashboard reads. With a `username`, the exporter signs in with basic auth.
   */
  opensearch?: OpenSearchSink
  /** The OTLP receiver addresses. Default `0.0.0.0:4317` (gRPC) and `0.0.0.0:4318` (HTTP). */
  otlp?: { grpc?: string; http?: string; corsOrigins?: string[] }
}

/** The OpenSearch log sink of {@link CollectorOptions}. */
export interface OpenSearchSink {
  /** The OpenSearch HTTP endpoint, for example `http://opensearch:9200`. */
  endpoint: string
  /** The prefix of the daily log index (`<index>-yyyy.MM.dd`). Default `benchdog-logs`. */
  index?: string
  username?: string
  password?: string
}

/** A pipeline of the Collector service. */
export interface CollectorPipeline {
  receivers: string[]
  processors: string[]
  exporters: string[]
}

/** The Collector config, as an object. `collectorYaml` writes it as YAML. */
export interface CollectorConfig {
  receivers: Record<string, unknown>
  connectors: Record<string, unknown>
  processors: Record<string, unknown>
  exporters: Record<string, unknown>
  extensions?: Record<string, unknown>
  service: { extensions?: string[]; pipelines: Record<string, CollectorPipeline> }
}

/** The config of `collector/otelcol.yaml`, which docker compose uses. */
export const COMPOSE_COLLECTOR: CollectorOptions = {
  clickhouse: {
    endpoint: 'tcp://clickhouse:9000',
    database: 'benchdog',
    username: '${env:CLICKHOUSE_USER}',
    password: '${env:CLICKHOUSE_PASSWORD}',
  },
}

/** The config of `collector/otelcol.opensearch.yaml`: docker compose with the OpenSearch sink. */
export const COMPOSE_COLLECTOR_OPENSEARCH: CollectorOptions = {
  ...COMPOSE_COLLECTOR,
  opensearch: { endpoint: 'http://opensearch:9200' },
}

/** The extension that signs the OpenSearch exporter in with basic auth. */
const OPENSEARCH_AUTH = 'basicauth/opensearch'

/** The exporter and the extensions of the OpenSearch log sink, or nothing with no sink. */
function openSearchSink(sink: OpenSearchSink | undefined): {
  exporters: Record<string, unknown>
  extensions: Record<string, unknown>
} {
  if (!sink) return { exporters: {}, extensions: {} }
  const auth = sink.username !== undefined
  return {
    exporters: {
      opensearch: {
        http: {
          endpoint: sink.endpoint,
          ...(auth ? { auth: { authenticator: OPENSEARCH_AUTH } } : {}),
        },
        logs_index: sink.index ?? 'benchdog-logs',
        logs_index_time_format: 'yyyy.MM.dd',
      },
    },
    extensions: auth
      ? {
          [OPENSEARCH_AUTH]: {
            client_auth: { username: sink.username, password: sink.password ?? '' },
          },
        }
      : {},
  }
}

/** The smallest key of the `hmac-sha256` hash of the Collector `redaction` processor. */
const MIN_HMAC_KEY_BYTES = 32

/**
 * A pattern for RE2 (Go), which has no lookaround. It removes each lookbehind and lookahead
 * group. The result matches each string that the pattern matches, and can match more. Thus the
 * Collector can redact more than the SDKs, but never less.
 */
export function re2Pattern(pattern: string): string {
  let out = ''
  let i = 0
  let inClass = false
  while (i < pattern.length) {
    const c = pattern[i]!
    if (c === '\\') {
      out += pattern.slice(i, i + 2)
      i += 2
      continue
    }
    if (inClass) {
      if (c === ']') inClass = false
      out += c
      i += 1
      continue
    }
    if (c === '[') {
      inClass = true
      out += c
      i += 1
      continue
    }
    if (/^\(\?<?[=!]/.test(pattern.slice(i, i + 4))) {
      i = groupEnd(pattern, i)
      continue
    }
    out += c
    i += 1
  }
  return out
}

/** The index after the `)` that closes the group that starts at `start`. */
function groupEnd(pattern: string, start: number): number {
  let depth = 0
  let inClass = false
  for (let i = start; i < pattern.length; i++) {
    const c = pattern[i]
    if (c === '\\') {
      i += 1
    } else if (inClass) {
      if (c === ']') inClass = false
    } else if (c === '[') {
      inClass = true
    } else if (c === '(') {
      depth += 1
    } else if (c === ')') {
      depth -= 1
      if (depth === 0) return i + 1
    }
  }
  return pattern.length
}

const escapeRe2 = (text: string): string => text.replace(/[\\.*+?()[\]{}|^$]/g, '\\$&')

/**
 * The key regex of a key rule: the key, or the key after a `.`, in any letter case. After
 * `flatten`, a nested value of the key is `<key>.<path>`, so the regex also matches the keys
 * under the key.
 */
const keyPattern = (keys: string[]): string =>
  `(?i)^(?:.*\\.)?(?:${keys.map(escapeRe2).join('|')})(?:\\..*)?$`

const DETECTOR_ORDER = Object.keys(DETECTORS) as Detector[]

interface Redaction {
  processors: Record<string, unknown>
  names: string[]
}

/**
 * Compiles the redaction rules for the Collector. The Collector cannot do all that the SDKs do:
 *
 * - The `transform` processor flattens nested maps and lists first (`a.b.0.c`), so ClickHouse
 *   has flat keys, and the key rules find nested keys.
 * - A key `drop` is exact: `delete_matching_keys` of the `transform` processor.
 * - A key `mask` or `hash`, and a value `mask` or `hash`, use the `redaction` processor. Its
 *   `hmac-sha256` is the hash of OBSERVE.md 4.2, so a string gives the same hash. It needs a salt
 *   of 32 bytes or more.
 * - A value `drop` masks the value: OTTL cannot remove a map key by its value.
 * - Detectors lose their lookaround (see {@link re2Pattern}), and `card` has no Luhn check.
 * - A key `hash` of a number hashes the Go string of the number, not its canonical JSON. A key
 *   `mask` or `hash` of a map or a list applies to each flat key under it.
 *
 * The SDKs apply the exact rules before the data leaves the process. The Collector is the second
 * line, for data from apps with no Benchdog SDK.
 */
function compileRedaction(rules: ObserveRules | undefined): Redaction {
  const list = rules?.redact ?? []
  const dropKeys = list.filter(r => r.keys && r.action === 'drop').flatMap(r => r.keys!)
  const keyPatterns = { hash: [] as string[], mask: [] as string[] }
  const values = { hash: [] as string[], mask: [] as string[] }
  for (const rule of list) {
    const target = rule.action === 'hash' ? 'hash' : 'mask'
    if (rule.keys) {
      if (rule.action !== 'drop') keyPatterns[target].push(keyPattern(rule.keys))
    } else if (rule.pattern !== undefined) {
      values[target].push(re2Pattern(rule.pattern))
    } else {
      for (const name of DETECTOR_ORDER.filter(d => rule.detect!.includes(d))) {
        values[target].push(re2Pattern(DETECTORS[name]))
      }
    }
  }

  const processors: Record<string, unknown> = {}
  const names: string[] = []
  // `flatten` first: the redaction processor and `delete_matching_keys` see only the top level.
  // After it, `{ "user": { "password": "x" } }` is `user.password`, which a key rule finds.
  const statements = (target: string) => [
    `flatten(${target})`,
    ...(dropKeys.length > 0
      ? [`delete_matching_keys(${target}, "${keyPattern(dropKeys).replace(/\\/g, '\\\\')}")`]
      : []),
  ]
  const group = (context: string) => [
    { context: 'resource', statements: statements('resource.attributes') },
    { context, statements: statements(`${context}.attributes`) },
  ]
  processors['transform/benchdog'] = {
    error_mode: 'ignore',
    trace_statements: group('span'),
    log_statements: group('log'),
    metric_statements: group('datapoint'),
  }
  names.push('transform/benchdog')
  if (keyPatterns.hash.length + values.hash.length > 0) {
    const salt = rules?.salt ?? ''
    const bytes = new TextEncoder().encode(salt).length
    if (bytes < MIN_HMAC_KEY_BYTES) {
      throw new Error(
        `The Collector hash (hmac-sha256) needs a salt of ${MIN_HMAC_KEY_BYTES} bytes or more. The salt has ${bytes} bytes.`,
      )
    }
    processors['redaction/benchdog_hash'] = {
      allow_all_keys: true,
      ...(keyPatterns.hash.length ? { blocked_key_patterns: keyPatterns.hash } : {}),
      ...(values.hash.length ? { blocked_values: values.hash } : {}),
      hash_function: 'hmac-sha256',
      hmac_key: salt,
      summary: 'silent',
    }
    names.push('redaction/benchdog_hash')
  }
  if (keyPatterns.mask.length + values.mask.length > 0) {
    processors['redaction/benchdog_mask'] = {
      allow_all_keys: true,
      ...(keyPatterns.mask.length ? { blocked_key_patterns: keyPatterns.mask } : {}),
      ...(values.mask.length ? { blocked_values: values.mask } : {}),
      masking_string: MASK,
      summary: 'silent',
    }
    names.push('redaction/benchdog_mask')
  }
  return { processors, names }
}

const ottlString = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
const pointer = (name: string) => `/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`
const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

const IS: Record<EventType, string[]> = {
  string: ['IsString'],
  number: ['IsInt', 'IsDouble'],
  integer: ['IsInt'],
  boolean: ['IsBool'],
  null: [],
  array: ['IsList'],
  object: ['IsMap'],
}

const ottlLiteral = (value: string | number | boolean | null) =>
  value === null ? 'nil' : typeof value === 'string' ? ottlString(value) : String(value)

/**
 * The statements that mark a rejected event (OBSERVE.md section 8.1): each one sets the log
 * attribute `benchdog.reject` to `<code> <path>`, if no statement before it set it. Only the top
 * level: OTTL cannot walk a map.
 */
function eventChecks(events: EventsFile): string[] {
  const set = (reason: string, condition: string) =>
    `set(log.attributes["${REJECT_ATTRIBUTE}"], ${ottlString(reason)}) where ${condition}`
  const names = Object.keys(events.events).sort(byCodeUnit)
  const known = names.map(n => `log.event_name == ${ottlString(n)}`).join(' or ')
  const statements = [
    set(
      'UNKNOWN_EVENT ',
      `log.event_name != "" and log.event_name != "${REPLAY_EVENT}"${names.length ? ` and not (${known})` : ''}`,
    ),
  ]
  for (const name of names) {
    const schema: EventSchema = events.events[name]!
    const is = `log.event_name == ${ottlString(name)} and log.attributes["${REJECT_ATTRIBUTE}"] == nil`
    const properties = schema.properties ?? {}
    const required = new Set(schema.required ?? [])
    for (const prop of [...new Set([...Object.keys(properties), ...required])].sort(byCodeUnit)) {
      const a = `log.attributes[${ottlString(prop)}]`
      const sub = properties[prop]
      if (required.has(prop))
        statements.push(set(`REQUIRED ${pointer(prop)}`, `${is} and ${a} == nil`))
      const types = sub?.type === undefined ? [] : [sub.type].flat()
      const checks = types.flatMap(t => IS[t])
      // A null value is no attribute, so the `!= nil` guard lets it through.
      if (checks.length > 0) {
        const any = checks.map(f => `${f}(${a})`).join(' or ')
        statements.push(set(`TYPE ${pointer(prop)}`, `${is} and ${a} != nil and not (${any})`))
      }
      if (sub?.enum) {
        const any = sub.enum.map(v => `${a} == ${ottlLiteral(v)}`).join(' or ')
        statements.push(set(`ENUM ${pointer(prop)}`, `${is} and ${a} != nil and not (${any})`))
      }
    }
  }
  return statements
}

/**
 * The OTel Collector (contrib) config for Benchdog: OTLP in, the redaction rules, tail sampling,
 * and the ClickHouse exporter with `create_schema: false` on the Benchdog schema. Log records
 * with an event name go to `bd_events`, and the replay chunks go to `bd_replays`. With the
 * `opensearch` option, the other log records also go to OpenSearch.
 */
export function collectorConfig(options: CollectorOptions): CollectorConfig {
  const redaction = compileRedaction(options.rules)
  const { database = 'benchdog', endpoint, username, password } = options.clickhouse
  const exporter = (extra: Record<string, unknown> = {}) => ({
    endpoint,
    database,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    create_schema: false,
    ...extra,
    // ClickHouse wants fewer, larger inserts.
    sending_queue: { batch: { flush_timeout: '5s', min_size: 10000 } },
  })
  const sink = openSearchSink(options.opensearch)
  const extensionNames = Object.keys(sink.extensions)
  const http: Record<string, unknown> = { endpoint: options.otlp?.http ?? '0.0.0.0:4318' }
  if (options.otlp?.corsOrigins?.length) {
    http.cors = {
      allowed_origins: options.otlp.corsOrigins,
      allowed_headers: ['traceparent', 'tracestate', 'baggage'],
    }
  }

  const checks: Record<string, unknown> = {}
  const checkNames: string[] = []
  if (options.events) {
    checks['transform/benchdog_events'] = {
      error_mode: 'ignore',
      log_statements: [{ context: 'log', statements: eventChecks(options.events) }],
    }
    checkNames.push('transform/benchdog_events')
  }

  return {
    receivers: {
      otlp: { protocols: { grpc: { endpoint: options.otlp?.grpc ?? '0.0.0.0:4317' }, http } },
    },
    connectors: {
      'routing/events': {
        default_pipelines: ['logs/otel'],
        table: [
          {
            context: 'log',
            condition: `log.event_name == "${REPLAY_EVENT}"`,
            pipelines: ['logs/replays'],
          },
          {
            context: 'log',
            condition: `log.attributes["${REJECT_ATTRIBUTE}"] != nil`,
            pipelines: ['logs/rejects'],
          },
          { context: 'log', condition: 'log.event_name != ""', pipelines: ['logs/events'] },
        ],
      },
    },
    processors: {
      memory_limiter: { check_interval: '1s', limit_percentage: 80, spike_limit_percentage: 20 },
      ...checks,
      ...redaction.processors,
      tail_sampling: {
        decision_wait: '10s',
        num_traces: 100000,
        expected_new_traces_per_sec: 1000,
        decision_cache: { sampled_cache_size: 500000, non_sampled_cache_size: 500000 },
        policies: [
          { name: 'errors', type: 'status_code', status_code: { status_codes: ['ERROR'] } },
          {
            name: 'slow',
            type: 'latency',
            latency: { threshold_ms: options.sampling?.slowMs ?? 2000 },
          },
          {
            name: 'replay',
            type: 'ottl_condition',
            ottl_condition: {
              error_mode: 'ignore',
              span: ['span.attributes["benchdog.replay"] == true'],
            },
          },
          {
            name: 'rest',
            type: 'probabilistic',
            probabilistic: { sampling_percentage: options.sampling?.keepPercent ?? 10 },
          },
        ],
      },
    },
    exporters: {
      clickhouse: exporter(),
      'clickhouse/events': exporter({ logs_table_name: 'bd_events' }),
      'clickhouse/rejects': exporter({ logs_table_name: 'bd_event_rejects' }),
      'clickhouse/replays': exporter({ logs_table_name: 'bd_replays' }),
      ...sink.exporters,
    },
    ...(extensionNames.length ? { extensions: sink.extensions } : {}),
    service: {
      ...(extensionNames.length ? { extensions: extensionNames } : {}),
      pipelines: {
        traces: {
          receivers: ['otlp'],
          processors: ['memory_limiter', ...redaction.names, 'tail_sampling'],
          exporters: ['clickhouse'],
        },
        metrics: {
          receivers: ['otlp'],
          processors: ['memory_limiter', ...redaction.names],
          exporters: ['clickhouse'],
        },
        logs: {
          receivers: ['otlp'],
          processors: ['memory_limiter', ...checkNames, ...redaction.names],
          exporters: ['routing/events'],
        },
        'logs/otel': {
          receivers: ['routing/events'],
          processors: [],
          exporters: ['clickhouse', ...Object.keys(sink.exporters)],
        },
        'logs/rejects': {
          receivers: ['routing/events'],
          processors: [],
          exporters: ['clickhouse/rejects'],
        },
        'logs/events': {
          receivers: ['routing/events'],
          processors: [],
          exporters: ['clickhouse/events'],
        },
        'logs/replays': {
          receivers: ['routing/events'],
          processors: [],
          exporters: ['clickhouse/replays'],
        },
      },
    },
  }
}

/** {@link collectorConfig} as YAML, for the `--config` file of the Collector. */
export function collectorYaml(options: CollectorOptions): string {
  return `# The Benchdog OTel Collector config. collectorYaml() in @benchdog-ts/observe writes it.
# Do not change it by hand: \`benchdog collector-config\` writes it again with your rules.
${stringify(collectorConfig(options), { lineWidth: 0 })}`
}
