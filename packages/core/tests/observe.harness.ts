import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

import {
  OBSERVE_VERSION,
  clientPayload,
  consentDecision,
  fingerprint,
  fingerprintText,
  redact,
  replayMasked,
  shouldExpose,
  validateEvent,
} from '../src/index.js'
import type {
  ClientPayload,
  ConsentDecision,
  ConsentState,
  EventValidation,
  EventsFile,
  Exposure,
  FlagSet,
  IssueError,
  Json,
  ObserveRules,
  ReplayElement,
} from '../src/index.js'

/**
 * The Observe rules of the core, as a harness, so that the tests check them with `should`. The
 * rules are pure functions, so no method uses a driver or the host.
 */
export class ObserveCoreHarness extends ComponentHarness {
  static create(): ObserveCoreHarness {
    return new ObserveCoreHarness({ driver: 'none' })
  }

  async version(): Promise<string> {
    return OBSERVE_VERSION
  }

  async validateEvent(
    file: EventsFile,
    name: string,
    properties: unknown,
  ): Promise<EventValidation> {
    return validateEvent(file, name, properties)
  }

  /** `shouldExpose` for each evaluation in order, with one new `seen` set. */
  async exposeAll(evaluations: Exposure[]): Promise<boolean[]> {
    const seen = new Set<string>()
    return evaluations.map(e => shouldExpose(seen, e))
  }

  async consentDecision(state: ConsentState, kind: string): Promise<ConsentDecision> {
    return consentDecision(state, kind)
  }

  async redact(input: Record<string, unknown>, rules: ObserveRules): Promise<Record<string, Json>> {
    return redact(input, rules)
  }

  /** `error` when `redact` refuses the rules, else `ok`. */
  async redactOutcome(input: Record<string, unknown>, rules: ObserveRules): Promise<string> {
    return redact(input, rules).then(
      () => 'ok',
      () => 'error',
    )
  }

  async replayMasked(unmask: string[], path: ReplayElement[]): Promise<boolean> {
    return replayMasked(unmask, path)
  }

  async fingerprintText(error: IssueError): Promise<string> {
    return fingerprintText(error)
  }

  async fingerprint(error: IssueError): Promise<string> {
    return fingerprint(error)
  }

  async clientPayload(
    flagSet: FlagSet,
    context: { actor: { id: string } },
    now: string,
    rules?: ObserveRules,
  ): Promise<ClientPayload> {
    return clientPayload(flagSet, context, {
      clock: () => Date.parse(now),
      ...(rules ? { rules } : {}),
    })
  }
}

// The host is not used. A harness class must have one.
const host: Selector = testId('benchdog-observe')
Harness({ host })(
  ObserveCoreHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)
