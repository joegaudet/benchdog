import type { EventsFile } from './observe.js'
import type { ObserveRules } from './redact.js'
import type { AuditInput } from './store.js'
import type { AuditSource } from './audit.js'
import type { Json } from './types.js'
import type { Experiment, IssueGroup } from './observe-store.js'

/** The state that a user gives an issue. */
export type IssueState = 'open' | 'resolved' | 'ignored'

/** The state of an issue that a user set, with the time of the change. */
export interface IssueStatus {
  fingerprint: string
  state: IssueState
  at: string
  /** For `resolved`: the release with the fix. Older releases do not make the issue regress. */
  release?: string
}

/** The Observe settings of one environment that the dashboard manages. */
export interface ObserveConfig {
  /** The Observe rules for the SDKs and the Collector (OBSERVE.md section 7). */
  rules: ObserveRules
  /** The events file (`benchdog.events.json`), or `null` when none is uploaded. */
  events: EventsFile | null
  /** The experiments, by key. */
  experiments: Experiment[]
  /**
   * The issues that a user changed, by fingerprint. An issue with no status is open.
   * shortcut: one config row holds all of them. Upgrade to a table when an environment has
   * thousands of changed issues.
   */
  issues: IssueStatus[]
}

/** One change to the Observe config. */
export type ObserveConfigChange =
  | { kind: 'rules'; rules: ObserveRules }
  | { kind: 'events'; events: EventsFile }
  /** Adds an experiment, or replaces the one with the same key. */
  | { kind: 'experiment'; experiment: Experiment }
  /** Sets the status of an issue, or replaces the one with the same fingerprint. */
  | { kind: 'issue'; issue: IssueStatus }
  /** Not a change of the config: the audit entry of a source map upload. */
  | { kind: 'sourceMap'; release: string; file: string }
  /** Not a change of the config: the audit entry of a GDPR or CCPA delete. */
  | { kind: 'subjectDeleted'; subject: string }

/** One audit entry of the Observe config. */
export interface ObserveAuditEntry {
  seq: number
  at: string
  environment: string
  action:
    | 'observe.rules'
    | 'observe.events'
    | 'observe.experiment'
    | 'observe.issue'
    | 'observe.sourcemap'
    | 'observe.subject.delete'
  actor: { id: string; name?: string }
  source: AuditSource
  reason?: string
  before: Json
  after: Json
}

/**
 * Where the Observe config is kept, with its own append-only audit log. The flag audit log
 * (SPEC section 8) is frozen at 1.0, so the Observe changes do not go into it.
 */
export interface ObserveConfigStore {
  load(environment: string): Promise<ObserveConfig>
  /** Applies the change and appends its audit entry in one step. */
  write(
    environment: string,
    change: ObserveConfigChange,
    audit: AuditInput,
  ): Promise<ObserveAuditEntry>
  /** The audit entries of an environment, oldest first. */
  auditLog(environment: string): Promise<ObserveAuditEntry[]>
}

const EMPTY: ObserveConfig = { rules: {}, events: null, experiments: [], issues: [] }

/** The audit entry for a change. A store calls this inside its write. */
export function observeAuditEntry(
  environment: string,
  config: ObserveConfig,
  change: ObserveConfigChange,
  audit: AuditInput,
  seq: number,
  now = Date.now(),
): ObserveAuditEntry {
  const before =
    change.kind === 'rules'
      ? config.rules
      : change.kind === 'events'
        ? config.events
        : change.kind === 'experiment'
          ? (config.experiments.find(e => e.key === change.experiment.key) ?? null)
          : change.kind === 'issue'
            ? (config.issues.find(i => i.fingerprint === change.issue.fingerprint) ?? null)
            : null
  const after =
    change.kind === 'rules'
      ? change.rules
      : change.kind === 'events'
        ? change.events
        : change.kind === 'experiment'
          ? change.experiment
          : change.kind === 'issue'
            ? change.issue
            : change.kind === 'sourceMap'
              ? { release: change.release, file: change.file }
              : { subject: change.subject }
  const actions = {
    rules: 'observe.rules',
    events: 'observe.events',
    experiment: 'observe.experiment',
    issue: 'observe.issue',
    sourceMap: 'observe.sourcemap',
    subjectDeleted: 'observe.subject.delete',
  } as const
  return {
    seq,
    at: new Date(now).toISOString(),
    environment,
    action: actions[change.kind],
    actor: { ...audit.actor },
    source: audit.source,
    ...(audit.reason === undefined ? {} : { reason: audit.reason }),
    before: structuredClone(before) as Json,
    after: structuredClone(after) as Json,
  }
}

/** The config after a change. */
export function applyObserveChange(
  config: ObserveConfig,
  change: ObserveConfigChange,
): ObserveConfig {
  if (change.kind === 'rules') return { ...config, rules: change.rules }
  if (change.kind === 'events') return { ...config, events: change.events }
  if (change.kind === 'experiment') {
    const others = config.experiments.filter(e => e.key !== change.experiment.key)
    return { ...config, experiments: [...others, change.experiment] }
  }
  if (change.kind === 'issue') {
    const others = config.issues.filter(i => i.fingerprint !== change.issue.fingerprint)
    return { ...config, issues: [...others, change.issue] }
  }
  return config
}

/**
 * The state of an issue: the status that a user set, or `regressed` when a resolved issue has an
 * error after the resolve. With a fix release, only that release or a release first seen after
 * the resolve makes it regress, because the old release can still run for some time.
 */
export function issueState(
  group: IssueGroup,
  status: IssueStatus | undefined,
): IssueState | 'regressed' {
  if (!status || status.state !== 'resolved') return status?.state ?? 'open'
  const at = Date.parse(status.at)
  const after = (iso: string) => Date.parse(iso) > at
  const regressed = status.release
    ? group.releases.some(
        r => after(r.lastSeen) && (r.release === status.release || after(r.firstSeen)),
      )
    : after(group.lastSeen)
  return regressed ? 'regressed' : 'resolved'
}

/** An {@link ObserveConfigStore} in memory, for tests, demos and one-process apps. */
export class MemoryObserveConfigStore implements ObserveConfigStore {
  private readonly configs = new Map<string, ObserveConfig>()
  private readonly logs = new Map<string, ObserveAuditEntry[]>()

  async load(environment: string): Promise<ObserveConfig> {
    return structuredClone(this.configs.get(environment) ?? EMPTY)
  }

  async write(
    environment: string,
    change: ObserveConfigChange,
    audit: AuditInput,
  ): Promise<ObserveAuditEntry> {
    const config = this.configs.get(environment) ?? EMPTY
    const log = this.logs.get(environment) ?? []
    const entry = observeAuditEntry(environment, config, change, audit, log.length + 1)
    this.configs.set(environment, structuredClone(applyObserveChange(config, change)))
    this.logs.set(environment, [...log, entry])
    return structuredClone(entry)
  }

  async auditLog(environment: string): Promise<ObserveAuditEntry[]> {
    return structuredClone(this.logs.get(environment) ?? [])
  }
}

const SYNTAX = '\\.*+?()[]{}|/^$'

/**
 * Checks that a custom redaction pattern is in the portable subset of OBSERVE.md section 4.4.
 * It gives one message for each problem, or `[]`. The dashboard form and the API use it.
 */
export function checkPattern(pattern: string): string[] {
  const errors = new Set<string>()
  let inClass = false
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!
    if (c === '\\') {
      const next = pattern[i + 1] ?? ''
      i += 1
      if (SYNTAX.includes(next) && next !== '') continue
      if (inClass && 'nrt-'.includes(next) && next !== '') continue
      if ('dwsbDWSB'.includes(next) && next !== '') {
        errors.add(`Do not use \\${next}. Use an explicit class such as [0-9].`)
      } else if (next === '-') {
        errors.add('Use \\- only in a class.')
      } else {
        errors.add(`Do not use the escape \\${next}.`)
      }
    } else if (inClass) {
      if (c === ']') inClass = false
    } else if (c === '[') {
      inClass = true
      if (pattern[i + 1] === '^') i += 1
    } else if (c === '.') {
      errors.add('Do not use ".". Use a class such as [^\\n].')
    } else if (c === '^' || c === '$') {
      errors.add('Do not use the anchors ^ and $.')
    } else if (c === '(' && pattern[i + 1] === '?' && pattern[i + 2] !== ':') {
      errors.add('Use only the groups (...) and (?:...).')
    }
  }
  if (errors.size > 0) return [...errors]
  let re: RegExp
  try {
    re = new RegExp(`^(?:${pattern})$`, 'u')
  } catch {
    return ['The pattern is not a valid regular expression.']
  }
  if (re.test('')) return ['The pattern must not match the empty text.']
  return []
}
