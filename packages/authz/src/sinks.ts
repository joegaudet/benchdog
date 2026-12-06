import type { DecisionEvent } from './authz.js'
import type { Policy, RoleDefinition } from './types.js'

export interface SampledDecisionsOptions {
  /** The most denials to send in one second. Default: 100. */
  denialsPerSecond?: number
  /** The part of the allows to send, from 0 to 1. Default: 0. */
  allowRate?: number
  clock?: () => number
  random?: () => number
}

/**
 * An `onDecision` hook that sends the denials (with a limit for each second) and a sample of
 * the allows to a sink, for example a log or an OpenTelemetry log exporter (decision 16).
 */
export function sampledDecisions(
  send: (event: DecisionEvent) => void,
  options: SampledDecisionsOptions = {},
): (event: DecisionEvent) => void {
  const limit = options.denialsPerSecond ?? 100
  const allowRate = options.allowRate ?? 0
  const clock = options.clock ?? Date.now
  const random = options.random ?? Math.random
  let second = -1
  let count = 0
  return event => {
    if (event.decision.allow) {
      if (allowRate > 0 && random() < allowRate) send(event)
      return
    }
    const now = Math.floor(clock() / 1000)
    if (now !== second) {
      second = now
      count = 0
    }
    if (count++ < limit) send(event)
  }
}

/** The OpenTelemetry tracer API that Authz uses (`trace.getTracer('...')`). */
export interface TracerLike {
  startSpan(
    name: string,
    options?: { attributes?: Record<string, string | number | boolean> },
  ): { setAttribute(key: string, value: string | number | boolean): unknown; end(): void }
}

/** The policy with the roles of the store. A store role takes the place of a code role. */
export const policyWithStoreRoles = (
  policy: Policy,
  roles: Record<string, RoleDefinition>,
): Policy => ({ ...policy, roles: { ...policy.roles, ...roles } })
