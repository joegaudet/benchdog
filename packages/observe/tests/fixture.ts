import type { OtlpLogsRequest, OtlpTracesRequest } from '../src/index.js'

/**
 * The OTLP data of the store contract. Each run uses its own service and environment names
 * (`<run>-production`), so a shared ClickHouse database can hold the data of more than one run.
 */
export function contractData(run: string, base: number) {
  const service = `${run}-shop`
  const ns = (ms: number) => `${BigInt(base + ms) * 1_000_000n}`
  const resource = (environment: string, release?: string) => ({
    attributes: [
      { key: 'service.name', value: { stringValue: service } },
      { key: 'deployment.environment.name', value: { stringValue: `${run}-${environment}` } },
      ...(release ? [{ key: 'service.version', value: { stringValue: release } }] : []),
    ],
  })
  const event = (ms: number, name: string, actor: string) => ({
    timeUnixNano: ns(ms),
    eventName: name,
    attributes: [
      { key: 'user.id', value: { stringValue: actor } },
      { key: 'total', value: { doubleValue: 9.5 } },
    ],
  })

  const exposure = (ms: number, unit: string, variant: string, key = 'user.id') => ({
    timeUnixNano: ns(ms),
    eventName: 'feature_flag.evaluation',
    attributes: [
      { key, value: { stringValue: unit } },
      { key: 'feature_flag.key', value: { stringValue: 'checkout' } },
      { key: 'feature_flag.result.variant', value: { stringValue: variant } },
    ],
  })
  const purchase = (ms: number, unit: string, total: number, key = 'user.id') => ({
    timeUnixNano: ns(ms),
    eventName: 'purchase',
    attributes: [
      { key, value: { stringValue: unit } },
      { key: 'total', value: { doubleValue: total } },
    ],
  })

  // The Collector sets `benchdog.reject` on an event that fails the events file.
  const reject = (ms: number, name: string, reason: string) => ({
    timeUnixNano: ns(ms),
    eventName: name,
    attributes: [{ key: 'benchdog.reject', value: { stringValue: reason } }],
  })

  // An error record of the RUM or a backend SDK: the fingerprint puts it in an issue.
  const error = (ms: number, print: string, type: string, message: string) => ({
    timeUnixNano: ns(ms),
    severityText: 'ERROR',
    severityNumber: 17,
    traceId: '1af7651916cd43dd8448eb211c80319c',
    spanId: 'a7ad6b7169203331',
    attributes: [
      { key: 'exception.type', value: { stringValue: type } },
      { key: 'exception.message', value: { stringValue: message } },
      { key: 'benchdog.fingerprint', value: { stringValue: print } },
    ],
  })
  const A = 'a'.repeat(64)
  const B = 'b'.repeat(64)
  const errorsOf = (release: string | undefined, logRecords: ReturnType<typeof error>[]) => ({
    resource: resource('errors', release),
    scopeLogs: [{ logRecords }],
  })

  const vital = (ms: number, name: string, value: number) => ({
    timeUnixNano: ns(ms),
    attributes: [
      { key: 'benchdog.kind', value: { stringValue: 'web_vital' } },
      { key: 'web_vital.name', value: { stringValue: name } },
      { key: 'web_vital.value', value: { doubleValue: value } },
    ],
  })

  // A chunk of a session replay: rrweb events as JSON in the body.
  const chunk = (ms: number, replay: string, seq: number, ids: Record<string, string>) => ({
    timeUnixNano: ns(ms),
    eventName: 'benchdog.replay',
    body: { stringValue: JSON.stringify([{ type: 3, timestamp: base + ms, data: { seq } }]) },
    attributes: [
      { key: 'benchdog.replay.id', value: { stringValue: replay } },
      { key: 'benchdog.replay.seq', value: { intValue: String(seq) } },
      ...Object.entries(ids).map(([key, value]) => ({ key, value: { stringValue: value } })),
    ],
  })
  const person = { 'session.id': 's1', 'user.id': 'user:7' }

  const logs: OtlpLogsRequest = {
    resourceLogs: [
      {
        resource: resource('production'),
        scopeLogs: [
          {
            logRecords: [
              event(0, 'checkout.completed', 'user:1'),
              event(60_000, 'checkout.completed', 'user:2'),
              event(120_000, 'cart.viewed', 'user:1'),
              event(3_600_000 + 5_000, 'checkout.completed', 'user:3'),
              reject(10_000, 'checkout.completed', 'REQUIRED /order_id'),
              reject(20_000, 'checkout.completed', 'REQUIRED /order_id'),
              reject(30_000, 'checkout.started', 'UNKNOWN_EVENT '),
              {
                timeUnixNano: ns(1_000),
                severityText: 'INFO',
                severityNumber: 9,
                body: { stringValue: 'Payment accepted for order 42' },
                traceId: '0af7651916cd43dd8448eb211c80319c',
                spanId: 'b7ad6b7169203331',
                attributes: [{ key: 'order.id', value: { intValue: '42' } }],
              },
              {
                timeUnixNano: ns(2_000),
                severityText: 'WARN',
                severityNumber: 13,
                body: { stringValue: 'Slow payment provider' },
              },
            ],
          },
        ],
      },
      {
        // The experiment `checkout`: exposures and purchases. `ms` is from 10:00.
        resource: resource('experiment'),
        scopeLogs: [
          {
            logRecords: [
              exposure(0, 'user:a', 'control'),
              exposure(600_000, 'user:a', 'treatment'),
              exposure(60_000, 'user:b', 'treatment'),
              exposure(120_000, 'anon-c', 'treatment', 'benchdog.anonymous_id'),
              exposure(180_000, 'user:d', 'control'),
              { ...exposure(0, 'user:e', 'on'), attributes: [] },
              purchase(300_000, 'user:a', 10),
              purchase(-3_600_000, 'user:a', 5),
              purchase(360_000, 'user:b', 20),
              purchase(420_000, 'user:b', 30),
              purchase(480_000, 'anon-c', 7, 'benchdog.anonymous_id'),
              purchase(2 * 86_400_000, 'user:d', 99),
            ],
          },
        ],
      },
      {
        resource: resource('development'),
        scopeLogs: [
          {
            logRecords: [
              event(0, 'checkout.completed', 'user:9'),
              {
                timeUnixNano: ns(1_500),
                severityText: 'INFO',
                severityNumber: 9,
                body: { stringValue: 'Payment accepted in development' },
              },
            ],
          },
        ],
      },
      errorsOf('1.0', [
        error(0, A, 'TypeError', 'No user 1'),
        error(60_000, A, 'TypeError', 'No user 1'),
      ]),
      errorsOf('1.1', [
        error(120_000, A, 'TypeError', 'No user 2'),
        error(30_000, B, 'RangeError', 'Bad page'),
        // Out of the range of the contract.
        error(2 * 86_400_000, B, 'RangeError', 'Bad page'),
      ]),
      {
        resource: resource('errors'),
        scopeLogs: [
          {
            logRecords: [
              error(90_000, B, 'RangeError', 'Bad page'),
              {
                timeUnixNano: ns(100_000),
                severityText: 'ERROR',
                severityNumber: 17,
                body: { stringValue: 'An error log with no fingerprint is not an issue' },
              },
            ],
          },
        ],
      },
      {
        // Web vitals of the RUM, for the alert metrics.
        resource: resource('vitals'),
        scopeLogs: [
          {
            logRecords: [
              ...[1200, 2500, 1800, 3000].map((v, i) => vital(i * 1000, 'LCP', v)),
              vital(5000, 'CLS', 0.1),
            ],
          },
        ],
      },
      {
        resource: resource('replay'),
        scopeLogs: [
          {
            logRecords: [
              chunk(5_000, 'r1', 1, person),
              chunk(0, 'r1', 0, person),
              chunk(10_000, 'r1', 2, person),
              chunk(60_000, 'r2', 0, { 'benchdog.anonymous_id': 'anon-9' }),
              // Out of the range of the contract.
              chunk(2 * 86_400_000, 'r3', 0, {}),
            ],
          },
        ],
      },
    ],
  }

  const AI_TRACE = '3af7651916cd43dd8448eb211c80319c'
  const genAi = (
    spanId: string,
    name: string,
    ms: number,
    duration: number,
    attributes: Record<string, string | number>,
    error = false,
  ) => ({
    traceId: AI_TRACE,
    spanId,
    parentSpanId: 'a000000000000001',
    name,
    kind: 3,
    startTimeUnixNano: ns(ms),
    endTimeUnixNano: ns(ms + duration),
    attributes: Object.entries(attributes).map(([key, value]) => ({
      key,
      value:
        typeof value === 'string'
          ? { stringValue: value }
          : Number.isInteger(value)
            ? { intValue: String(value) }
            : { doubleValue: value },
    })),
    ...(error ? { status: { code: 2 } } : {}),
  })
  const chat = {
    'gen_ai.operation.name': 'chat',
    'gen_ai.provider.name': 'openai',
    'gen_ai.request.model': 'gpt-4o',
    'gen_ai.response.model': 'gpt-4o-2024-08-06',
  }
  const aiSpans = [
    {
      traceId: AI_TRACE,
      spanId: 'a000000000000001',
      name: 'POST /chat',
      kind: 2,
      startTimeUnixNano: ns(0),
      endTimeUnixNano: ns(900),
      status: { code: 2 },
    },
    genAi('a000000000000002', 'embeddings text-embedding-3-small', 50, 50, {
      'gen_ai.operation.name': 'embeddings',
      'gen_ai.system': 'openai',
      'gen_ai.request.model': 'text-embedding-3-small',
      'gen_ai.usage.input_tokens': 8,
      'benchdog.gen_ai.cost_usd': 0.00001,
    }),
    genAi('a000000000000003', 'chat gpt-4o', 100, 600, {
      ...chat,
      'gen_ai.usage.input_tokens': 120,
      'gen_ai.usage.output_tokens': 30,
      'benchdog.gen_ai.cost_usd': 0.0006,
    }),
    genAi(
      'a000000000000004',
      'chat gpt-4o',
      750,
      100,
      { ...chat, 'gen_ai.usage.input_tokens': 50, 'benchdog.gen_ai.cost_usd': 0.0002 },
      true,
    ),
  ]

  const traces: OtlpTracesRequest = {
    resourceSpans: [
      {
        resource: resource('production'),
        scopeSpans: [
          {
            spans: [
              {
                traceId: '0af7651916cd43dd8448eb211c80319c',
                spanId: 'c8be7c827a314442',
                parentSpanId: 'b7ad6b7169203331',
                name: 'SELECT orders',
                kind: 3,
                startTimeUnixNano: ns(1_100),
                endTimeUnixNano: ns(1_120),
                attributes: [{ key: 'db.system', value: { stringValue: 'postgresql' } }],
              },
              {
                traceId: '0af7651916cd43dd8448eb211c80319c',
                spanId: 'b7ad6b7169203331',
                name: 'POST /checkout',
                kind: 2,
                startTimeUnixNano: ns(1_000),
                endTimeUnixNano: ns(1_250),
                attributes: [
                  { key: 'http.request.method', value: { stringValue: 'POST' } },
                  { key: 'http.response.status_code', value: { intValue: '500' } },
                ],
                status: { code: 2, message: 'boom' },
              },
            ],
          },
        ],
      },
      {
        // A chat request with AI spans (OTel GenAI conventions). The error keeps it in sampling.
        resource: resource('ai'),
        scopeSpans: [{ spans: aiSpans }],
      },
    ],
  }

  return { logs, traces }
}
