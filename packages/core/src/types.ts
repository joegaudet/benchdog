/** A JSON value. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

/** The value type of a flag. */
export type FlagType = 'boolean' | 'string' | 'number' | 'object'

/** An expression in the Flipper expression JSON format (SPEC section 6). */
export type Expression =
  null | boolean | number | string | { [fn: string]: Expression | Expression[] }

/** One possible value of a flag. */
export interface Variation {
  key: string
  value: Json
}

/** The Flipper-style gates of a flag (SPEC section 3). A missing field is a closed gate. */
export interface Gates {
  boolean?: boolean
  actors?: string[]
  groups?: string[]
  percentageOfActors?: number
  percentageOfTime?: number
  expression?: Expression
}

/** What to serve: one variation, or a weighted rollout. */
export type Serve = { variation: string } | { rollout: { variation: string; weight: number }[] }

/** A targeting rule. */
export interface Rule {
  id: string
  expression: Expression
  serve: Serve
}

/** A scheduled change (SPEC section 4). */
export interface ScheduleStep {
  at: string
  set: { enabled?: boolean; gates?: Gates; fallthrough?: Serve }
}

/** A flag in one environment (SPEC section 3). */
export interface Flag {
  key: string
  type?: FlagType
  variations?: Variation[]
  offVariation?: string
  onVariation?: string
  enabled?: boolean
  gates?: Gates
  rules?: Rule[]
  fallthrough?: Serve
  prerequisites?: { flag: string; variation: string }[]
  schedule?: ScheduleStep[]
  tags?: string[]
  /** The team, person or email that owns the flag. It has no effect on evaluation. */
  owner?: string
}

/** All flags and segments of one environment (SPEC section 2). */
export interface FlagSet {
  environment?: string
  flags: Record<string, Flag>
  segments?: Record<string, Expression>
}

/** The thing that a flag is evaluated for. */
export interface Actor {
  id: string
  attributes?: Record<string, Json>
}

/** The evaluation context (SPEC section 5.1). */
export interface Context {
  actor?: Actor
  /** The evaluation time (RFC 3339). The clock if missing. */
  now?: string
  /** A number in [0, 1) for the percentage-of-time gate. A random number if missing. */
  random?: number
  /**
   * The names of the groups that the actor is a member of. When it is present, the group gate
   * uses only this list and does not call the group predicates (SPEC section 5.5).
   */
  memberOf?: string[]
}

/** Group predicates that the host app registers in code (SPEC section 5.5). */
export type GroupRegistry = Record<string, (actor: Actor) => boolean>

/** An OpenFeature reason (SPEC section 5.2). */
export type Reason =
  'STATIC' | 'TARGETING_MATCH' | 'SPLIT' | 'DEFAULT' | 'DISABLED' | 'PREREQUISITE_FAILED' | 'ERROR'

/** The step that decided an evaluation. */
export type Gate =
  | 'boolean'
  | 'actor'
  | 'group'
  | 'expression'
  | 'rule'
  | 'percentageOfActors'
  | 'percentageOfTime'
  | 'fallthrough'
  | 'disabled'
  | 'prerequisite'

/** Why an evaluation gave the default value. */
export type ErrorCode = 'FLAG_NOT_FOUND' | 'TYPE_MISMATCH' | 'INVALID_FLAG'

/** The result of one evaluation (SPEC section 5.2). */
export interface EvaluationResult<T = unknown> {
  value: T
  variation: string | null
  reason: Reason
  gate: Gate | null
  ruleId?: string
  errorCode?: ErrorCode
}
