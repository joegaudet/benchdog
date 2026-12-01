import { bucket } from './bucket.js'
import { evaluateExpression, truthy } from './expression.js'
import type {
  Actor,
  Context,
  ErrorCode,
  EvaluationResult,
  Flag,
  FlagSet,
  FlagType,
  Gate,
  Gates,
  GroupRegistry,
  Json,
  Reason,
  ScheduleStep,
  Serve,
  Variation,
} from './types.js'

/** Options for {@link evaluate}. */
export interface EvaluateOptions {
  /** The type that the caller asks for. Another flag type gives `TYPE_MISMATCH`. */
  expectedType?: FlagType | undefined
  /** The group predicates (SPEC section 5.5). */
  groups?: GroupRegistry | undefined
  /** The clock, in milliseconds. `Date.now` if missing. */
  clock?: () => number
  /** The random number source for the percentage-of-time gate. `Math.random` if missing. */
  random?: () => number
}

const BOOLEAN_VARIATIONS: Variation[] = [
  { key: 'off', value: false },
  { key: 'on', value: true },
]

const error = <T>(defaultValue: T, errorCode: ErrorCode): EvaluationResult<T> => ({
  value: defaultValue,
  variation: null,
  reason: 'ERROR',
  gate: null,
  errorCode,
})

class InvalidFlag extends Error {}

interface Run {
  set: FlagSet
  actor: Actor | undefined
  now: number
  random: number
  groups: GroupRegistry
}

/**
 * The flag with each schedule step at or before `now` applied (SPEC section 4). The steps that
 * are not due stay in `schedule`, in their order; with none left, `schedule` is removed.
 */
export function applySchedule(flag: Flag, now: number): { flag: Flag; applied: ScheduleStep[] } {
  const steps = (flag.schedule ?? []).map((step, index) => ({
    step,
    index,
    at: Date.parse(step.at),
  }))
  const due = steps.filter(s => s.at <= now).sort((a, b) => a.at - b.at || a.index - b.index)
  if (due.length === 0) return { flag, applied: [] }
  let result: Flag = { ...flag, gates: { ...flag.gates } }
  for (const { step } of due) {
    const { enabled, gates, fallthrough } = step.set
    result = {
      ...result,
      ...(enabled === undefined ? {} : { enabled }),
      ...(fallthrough === undefined ? {} : { fallthrough }),
      gates: { ...result.gates, ...gates },
    }
  }
  const later = steps.filter(s => s.at > now).map(s => s.step)
  const { schedule: _schedule, ...rest } = result
  return {
    flag: later.length ? { ...rest, schedule: later } : rest,
    applied: due.map(s => s.step),
  }
}

function decide(flag: Flag, run: Run, visiting: Set<string>): Omit<EvaluationResult, 'value'> {
  const variations = flag.variations ?? BOOLEAN_VARIATIONS
  const off = flag.offVariation ?? 'off'
  const on = flag.onVariation ?? 'on'
  const result = (variation: string, reason: Reason, gate: Gate, ruleId?: string) => {
    if (!variations.some(v => v.key === variation)) throw new InvalidFlag(variation)
    return { variation, reason, gate, ...(ruleId === undefined ? {} : { ruleId }) }
  }
  const serve = (target: Serve, gate: 'rule' | 'fallthrough', salt: string, ruleId?: string) => {
    if ('variation' in target) {
      return result(target.variation, gate === 'rule' ? 'TARGETING_MATCH' : 'DEFAULT', gate, ruleId)
    }
    if (!run.actor) return result(off, 'DEFAULT', gate, ruleId)
    const b = bucket(`${flag.key}:${salt}${run.actor.id}`)
    let sum = 0
    for (const item of target.rollout) {
      sum += item.weight * 1000
      if (b < sum) return result(item.variation, 'SPLIT', gate, ruleId)
    }
    return result(target.rollout[target.rollout.length - 1]!.variation, 'SPLIT', gate, ruleId)
  }

  if (flag.enabled === false) return result(off, 'DISABLED', 'disabled')

  for (const prerequisite of flag.prerequisites ?? []) {
    const other = run.set.flags[prerequisite.flag]
    const met =
      other !== undefined &&
      !visiting.has(prerequisite.flag) &&
      inner(other, run, new Set([...visiting, prerequisite.flag])).variation ===
        prerequisite.variation
    if (!met) return result(off, 'PREREQUISITE_FAILED', 'prerequisite')
  }

  const gates: Gates = flag.gates ?? {}
  const { actor } = run
  const scope = { flagKey: flag.key, actor, now: run.now / 1000, segments: run.set.segments ?? {} }

  if (gates.boolean === true) return result(on, 'STATIC', 'boolean')
  if (actor && gates.actors?.includes(actor.id)) return result(on, 'TARGETING_MATCH', 'actor')
  if (actor && gates.groups?.some(name => run.groups[name]?.(actor) === true)) {
    return result(on, 'TARGETING_MATCH', 'group')
  }
  if (gates.expression != null && truthy(evaluateExpression(gates.expression, scope))) {
    return result(on, 'TARGETING_MATCH', 'expression')
  }
  for (const rule of flag.rules ?? []) {
    if (truthy(evaluateExpression(rule.expression, scope))) {
      return serve(rule.serve, 'rule', rule.id, rule.id)
    }
  }
  if (actor && bucket(flag.key + actor.id) < (gates.percentageOfActors ?? 0) * 1000) {
    return result(on, 'SPLIT', 'percentageOfActors')
  }
  if (run.random < (gates.percentageOfTime ?? 0) / 100) {
    return result(on, 'SPLIT', 'percentageOfTime')
  }
  return serve(flag.fallthrough ?? { variation: off }, 'fallthrough', 'variant')
}

function inner(flag: Flag, run: Run, visiting: Set<string>): Omit<EvaluationResult, 'value'> {
  return decide(applySchedule(flag, run.now).flag, run, visiting)
}

/**
 * Evaluates one flag for a context (SPEC section 5). It never throws: a problem gives
 * `defaultValue` with the reason `ERROR`.
 */
export function evaluate<T = Json>(
  flagSet: FlagSet,
  key: string,
  context: Context,
  defaultValue: T,
  options: EvaluateOptions = {},
): EvaluationResult<T> {
  const flag = flagSet.flags[key]
  if (!flag) return error(defaultValue, 'FLAG_NOT_FOUND')
  const type = flag.type ?? 'boolean'
  if (options.expectedType && options.expectedType !== type) {
    return error(defaultValue, 'TYPE_MISMATCH')
  }
  const now = context.now === undefined ? (options.clock ?? Date.now)() : Date.parse(context.now)
  const run: Run = {
    set: flagSet,
    actor: context.actor,
    now,
    random: context.random ?? (options.random ?? Math.random)(),
    // With `memberOf` in the context, only that list counts (SPEC section 5.5).
    groups: context.memberOf
      ? Object.fromEntries(context.memberOf.map(name => [name, () => true]))
      : (options.groups ?? {}),
  }
  try {
    const decision = inner(flag, run, new Set([key]))
    const variation = (flag.variations ?? BOOLEAN_VARIATIONS).find(
      v => v.key === decision.variation,
    )!
    return { value: variation.value as T, ...decision }
  } catch (e) {
    if (e instanceof InvalidFlag) return error(defaultValue, 'INVALID_FLAG')
    throw e
  }
}
