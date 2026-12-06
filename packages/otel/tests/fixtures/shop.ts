// The code of a small shop app. The tests find each line by its `line:` or `next line:` comment,
// so a change in this file does not change the tests.
import { SpanKind } from '@opentelemetry/api'
import type { Tracer } from '@opentelemetry/api'
import type { Logger } from 'pino'

import { runJob, traced, withIncomingContext } from '../../src/index.js'

export const BROWSER_HEADERS = {
  traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
}

/** A service method in a `traced()` span. */
export function charge(): Promise<string> {
  return traced('PaymentService.charge', () => 'charged') // line: traced
}

/** A worker that runs a job. */
export function sendReceipt(data: Record<string, unknown>): Promise<string> {
  return runJob('send-receipt', data, () => 'sent') // line: runJob
}

/** The server span of a request, with a nested server span and a client span. */
export function checkout(tracer: Tracer): void {
  withIncomingContext(BROWSER_HEADERS, function handleCheckout() {
    // next line: server
    tracer.startActiveSpan('POST /checkout', { kind: SpanKind.SERVER }, span => {
      tracer.startActiveSpan('GET /inner', { kind: SpanKind.SERVER }, inner => inner.end())
      tracer.startActiveSpan('SELECT orders', { kind: SpanKind.CLIENT }, db => db.end())
      span.end()
    })
  })
}

/** Two log lines: an info and a warn. */
export function logLines(log: Logger): void {
  log.info('Cart opened') // line: info
  log.warn('Card declined') // line: warn
}

export class PaymentDeclined extends Error {
  override name = 'PaymentDeclined'
}

/** Throws: the context lines have a live API key. */
export function chargeCard(): never {
  const apiKey = 'sk_live_abcdefghijklmnop1234'
  throw new PaymentDeclined(`card_declined after ${apiKey.length} tries`) // line: throw
}

/** A job that fails. */
export function chargeJob(data: Record<string, unknown>): Promise<never> {
  return runJob('charge-card', data, () => chargeCard())
}

/** A traced call that fails. */
export function tracedCharge(): Promise<never> {
  return traced('PaymentService.charge', () => chargeCard())
}
