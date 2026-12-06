// NFR-2: the added time of the code origin for each request with 1 entry span. Run it after
// `pnpm build`: `node scripts/code-origin-bench.mjs`. It prints JSON with the p50 of each run in µs.
import { SpanKind, trace } from '@opentelemetry/api'

import { startBenchdogOtel, withIncomingContext } from '../dist/index.js'

const REQUESTS = 10_000
const WARMUP = 2_000
const HEADERS = { traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01' }

/** An exporter that drops each span: the benchmark measures the SDK, not the export. */
const drop = {
  export: (_spans, done) => done({ code: 0 }),
  shutdown: async () => undefined,
}

/** One request: an entry span with a remote parent, and a child span. */
function handleRequest(tracer) {
  withIncomingContext(HEADERS, () =>
    tracer.startActiveSpan('GET /checkout', { kind: SpanKind.SERVER }, span => {
      tracer.startActiveSpan('SELECT orders', { kind: SpanKind.CLIENT }, db => db.end())
      span.end()
    }),
  )
}

const p50 = times => {
  const sorted = [...times].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/** The p50 time of 1 request in µs, with or without the code origin. */
async function run(codeOrigin) {
  const otel = startBenchdogOtel({
    service: 'bench',
    environment: 'bench',
    codeOrigin,
    spanExporter: drop,
    logExporter: drop,
    batch: true,
  })
  const tracer = trace.getTracer('bench')
  for (let i = 0; i < WARMUP; i++) handleRequest(tracer)
  const times = new Array(REQUESTS)
  for (let i = 0; i < REQUESTS; i++) {
    const start = process.hrtime.bigint()
    handleRequest(tracer)
    times[i] = Number(process.hrtime.bigint() - start) / 1000
  }
  await otel.shutdown()
  return p50(times)
}

// Two rounds in turn, so a slow moment of the machine does not hit only one side. The best p50
// of each side counts.
const off = []
const on = []
for (let round = 0; round < 2; round++) {
  off.push(await run(false))
  on.push(await run(true))
}
const offP50 = Math.min(...off)
const onP50 = Math.min(...on)
console.log(
  JSON.stringify({
    requests: REQUESTS,
    offP50: Number(offP50.toFixed(2)),
    onP50: Number(onP50.toFixed(2)),
    differenceP50: Number((onP50 - offP50).toFixed(2)),
  }),
)
