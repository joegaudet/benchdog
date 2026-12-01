import { evaluate } from '@benchdog-ts/core'
import type { Benchdog, FlagDeclarations, FlagType, GroupRegistry, Json } from '@benchdog-ts/core'
import type { BrowserClient } from '@benchdog-ts/client'
import { ErrorCode } from '@openfeature/core'
import type { EvaluationContext, JsonValue, ResolutionDetails } from '@openfeature/core'

const ERRORS: Record<string, ErrorCode> = {
  FLAG_NOT_FOUND: ErrorCode.FLAG_NOT_FOUND,
  TYPE_MISMATCH: ErrorCode.TYPE_MISMATCH,
  INVALID_FLAG: ErrorCode.GENERAL,
}

/** The OpenFeature context as a Benchdog actor: `targetingKey` is the id, the rest are attributes. */
function actorOf(context: EvaluationContext) {
  const { targetingKey, ...attributes } = context
  return targetingKey
    ? { actor: { id: targetingKey, attributes: attributes as Record<string, Json> } }
    : {}
}

/**
 * An OpenFeature server provider. It evaluates from the snapshot of a Benchdog client, so an
 * evaluation does no I/O:
 *
 * ```ts
 * await OpenFeature.setProviderAndWait(new BenchdogServerProvider(benchdog, { groups }))
 * ```
 */
export class BenchdogServerProvider {
  readonly metadata = { name: 'benchdog' } as const
  readonly runsOn = 'server' as const
  readonly #benchdog: Benchdog<FlagDeclarations>
  readonly #groups: GroupRegistry

  constructor(benchdog: Benchdog<FlagDeclarations>, options: { groups?: GroupRegistry } = {}) {
    this.#benchdog = benchdog
    this.#groups = options.groups ?? {}
  }

  initialize(): Promise<void> {
    return this.#benchdog.ready()
  }

  #resolve<T>(
    key: string,
    defaultValue: T,
    context: EvaluationContext,
    type: FlagType,
  ): ResolutionDetails<T> {
    const result = evaluate(this.#benchdog.snapshot, key, actorOf(context), defaultValue, {
      expectedType: type,
      groups: this.#groups,
    })
    if (result.reason === 'ERROR') {
      return {
        value: defaultValue,
        reason: 'ERROR',
        errorCode: ERRORS[result.errorCode ?? ''] ?? ErrorCode.GENERAL,
      }
    }
    return {
      value: result.value,
      reason: result.reason,
      ...(result.variation ? { variant: result.variation } : {}),
      flagMetadata: {
        gate: result.gate ?? '',
        ...(result.ruleId ? { ruleId: result.ruleId } : {}),
      },
    }
  }

  resolveBooleanEvaluation(key: string, defaultValue: boolean, context: EvaluationContext) {
    return Promise.resolve(this.#resolve(key, defaultValue, context, 'boolean'))
  }

  resolveStringEvaluation(key: string, defaultValue: string, context: EvaluationContext) {
    return Promise.resolve(this.#resolve(key, defaultValue, context, 'string'))
  }

  resolveNumberEvaluation(key: string, defaultValue: number, context: EvaluationContext) {
    return Promise.resolve(this.#resolve(key, defaultValue, context, 'number'))
  }

  resolveObjectEvaluation<T extends JsonValue>(
    key: string,
    defaultValue: T,
    context: EvaluationContext,
  ) {
    return Promise.resolve(this.#resolve(key, defaultValue, context, 'object'))
  }
}

const typeOf = (value: unknown): FlagType | undefined => {
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'string') return 'string'
  if (typeof value === 'number') return 'number'
  if (value !== null && typeof value === 'object') return 'object'
  return undefined
}

/**
 * An OpenFeature web provider. The server evaluated the flags for the user, so this provider only
 * reads the payload of the Benchdog browser client. The reason is `CACHED`.
 */
export class BenchdogWebProvider {
  readonly metadata = { name: 'benchdog' } as const
  readonly runsOn = 'client' as const
  readonly #client: BrowserClient<FlagDeclarations>

  constructor(client: BrowserClient<FlagDeclarations>) {
    this.#client = client
  }

  initialize(): Promise<void> {
    return this.#client.ready()
  }

  #resolve<T>(key: string, defaultValue: T, type: FlagType): ResolutionDetails<T> {
    const entry = this.#client.payload?.flags[key]
    if (!entry) return { value: defaultValue, reason: 'ERROR', errorCode: ErrorCode.FLAG_NOT_FOUND }
    const overrides = this.#client.overrides()
    const value: unknown = key in overrides ? overrides[key] : entry.value
    if (typeOf(value) !== type)
      return { value: defaultValue, reason: 'ERROR', errorCode: ErrorCode.TYPE_MISMATCH }
    return {
      value: value as T,
      reason: 'CACHED',
      ...(entry.variation ? { variant: entry.variation } : {}),
    }
  }

  resolveBooleanEvaluation(key: string, defaultValue: boolean) {
    return this.#resolve(key, defaultValue, 'boolean')
  }

  resolveStringEvaluation(key: string, defaultValue: string) {
    return this.#resolve(key, defaultValue, 'string')
  }

  resolveNumberEvaluation(key: string, defaultValue: number) {
    return this.#resolve(key, defaultValue, 'number')
  }

  resolveObjectEvaluation<T extends JsonValue>(key: string, defaultValue: T) {
    return this.#resolve(key, defaultValue, 'object')
  }
}
