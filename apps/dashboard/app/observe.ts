import { tracked } from '@glimmer/tracking'
import { DETECTORS, checkPattern, isUnmaskSelector } from '@benchdog-ts/core'
import type {
  Detector,
  EventsFile,
  Experiment,
  IssueState,
  Metric,
  ObserveRules,
  RedactRule,
} from '@benchdog-ts/core'

/** The matcher of a redaction rule (OBSERVE.md section 4.1). */
export type MatcherKind = 'keys' | 'detect' | 'pattern'
export type RedactAction = 'drop' | 'mask' | 'hash'

export const DETECTOR_NAMES = Object.keys(DETECTORS) as Detector[]

/** One redaction rule, as a row of the form holds it. `value` is text: a list or a pattern. */
export class RuleRow {
  @tracked id: string
  @tracked kind: MatcherKind
  @tracked value: string
  @tracked action: RedactAction
  constructor(id = '', kind: MatcherKind = 'keys', value = '', action: RedactAction = 'drop') {
    this.id = id
    this.kind = kind
    this.value = value
    this.action = action
  }
}

const list = (text: string) =>
  text
    .split(/[\s,]+/)
    .map(s => s.trim())
    .filter(Boolean)

export function rowsFromRules(rules: ObserveRules): RuleRow[] {
  return (rules.redact ?? []).map(r =>
    r.keys
      ? new RuleRow(r.id, 'keys', r.keys.join(', '), r.action)
      : r.detect
        ? new RuleRow(r.id, 'detect', r.detect.join(', '), r.action)
        : new RuleRow(r.id, 'pattern', r.pattern ?? '', r.action),
  )
}

function ruleFromRow(row: RuleRow): RedactRule {
  const base = { id: row.id.trim(), action: row.action }
  if (row.kind === 'pattern') return { ...base, pattern: row.value }
  if (row.kind === 'detect') return { ...base, detect: list(row.value) as Detector[] }
  return { ...base, keys: list(row.value) }
}

/** The problems of the rows, in words that say what to do. */
export function rowProblems(rows: RuleRow[]): string[] {
  const found = new Set<string>()
  const ids = rows.map(r => r.id.trim())
  if (ids.some(id => !id)) found.add('Give each rule an id.')
  if (new Set(ids).size !== ids.length) found.add('Give each rule its own id.')
  for (const row of rows) {
    const name = row.id.trim() || 'with no id'
    if (row.kind === 'pattern') {
      if (!row.value) found.add(`Rule ${name}: type a pattern.`)
      else for (const p of checkPattern(row.value)) found.add(`Rule ${name}: ${p}`)
    } else if (list(row.value).length === 0) {
      found.add(`Rule ${name}: type one ${row.kind === 'keys' ? 'key' : 'detector'} or more.`)
    } else if (row.kind === 'detect') {
      const bad = list(row.value).filter(d => !(DETECTOR_NAMES as string[]).includes(d))
      if (bad.length > 0) {
        found.add(`Rule ${name}: use only the detectors ${DETECTOR_NAMES.join(', ')}.`)
      }
    }
  }
  return [...found]
}

/** The privacy settings form: the redaction rules, the salt and the replay unmask list. */
export class PrivacySettings {
  @tracked rules: RuleRow[]
  @tracked salt: string
  /** One selector on each line. */
  @tracked unmask: string
  @tracked reason = ''
  constructor(rules: ObserveRules = {}) {
    this.rules = rowsFromRules(rules)
    this.salt = rules.salt ?? ''
    this.unmask = (rules.unmask ?? []).join('\n')
  }

  /** The rules for `PUT /observe/rules`. With no salt, the server makes one for a hash rule. */
  toRules(): ObserveRules {
    const unmask = this.unmask
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean)
    return {
      ...(this.salt.trim() ? { salt: this.salt.trim() } : {}),
      ...(this.rules.length ? { redact: this.rules.map(ruleFromRow) } : {}),
      ...(unmask.length ? { unmask } : {}),
    }
  }
}

export const validatePrivacy = (m: PrivacySettings): Record<string, string[]> => {
  const errors: Record<string, string[]> = {}
  const rows = rowProblems(m.rules)
  if (rows.length) errors.rules = rows
  const salt = m.salt.trim()
  if (salt && new TextEncoder().encode(salt).length < 32) {
    errors.salt = ['Use 32 characters or more, or leave it empty and the server makes one.']
  }
  const refused = m.unmask
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !isUnmaskSelector(line))
  if (refused.length) {
    errors.unmask = refused.map(
      line =>
        `Replay cannot use "${line}". Use one compound selector: a tag, #id, .class, [attr] or [attr="value"].`,
    )
  }
  if (!m.reason.trim()) errors.reason = ['Say why you change the rules. It goes in the audit log.']
  return errors
}

/** The form that uploads an events file. */
export class EventsUpload {
  @tracked file: string
  @tracked reason = ''
  constructor(events: EventsFile | null) {
    this.file = events ? JSON.stringify(events, null, 2) : ''
  }

  parsed(): EventsFile | null {
    try {
      const value = JSON.parse(this.file) as unknown
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const events = (value as { events?: unknown }).events
        if (events && typeof events === 'object' && !Array.isArray(events))
          return value as EventsFile
      }
    } catch {
      // Falls through.
    }
    return null
  }
}

export const validateEventsUpload = (m: EventsUpload): Record<string, string[]> => {
  const errors: Record<string, string[]> = {}
  if (!m.parsed()) {
    errors.file = ['Paste the JSON of benchdog.events.json: an object with an "events" object.']
  }
  if (!m.reason.trim()) errors.reason = ['Say why you change the events. It goes in the audit log.']
  return errors
}

/** The consent settings form (OBSERVE.md section 3.3). */
export class ConsentSettings {
  @tracked mode: 'opt-in' | 'opt-out' | null
  @tracked version: string
  @tracked policyUrl: string
  @tracked reason = ''
  constructor(rules: ObserveRules = {}) {
    this.mode = rules.consent?.mode ?? 'opt-in'
    this.version = rules.consent?.version ?? ''
    this.policyUrl = rules.consent?.policyUrl ?? ''
  }

  /** The rules with these consent settings. The other rules stay as they are. */
  apply(rules: ObserveRules): ObserveRules {
    const policyUrl = this.policyUrl.trim()
    return {
      ...rules,
      consent: {
        mode: this.mode ?? 'opt-in',
        version: this.version.trim(),
        ...(policyUrl ? { policyUrl } : {}),
      },
    }
  }
}

export const validateConsentSettings = (m: ConsentSettings): Record<string, string[]> => {
  const errors: Record<string, string[]> = {}
  if (!m.version.trim())
    errors.version = ['Type a version, for example 2026-12. A new version asks each user again.']
  const url = m.policyUrl.trim()
  if (url && !/^https?:\/\/\S+$/.test(url))
    errors.policyUrl = ['Type a full URL, for example https://shop.example/privacy.']
  if (!m.reason.trim())
    errors.reason = ['Say why you change the consent settings. It goes in the audit log.']
  return errors
}

/** The form of a GDPR or CCPA request for one person. */
export class SubjectRequest {
  @tracked subject = ''
  @tracked reason = ''
}

export const validateSubjectExport = (m: SubjectRequest): Record<string, string[]> =>
  m.subject.trim() ? {} : { subject: ['Type an actor id or an anonymous id, for example user:42.'] }

export const validateSubjectDelete = (m: SubjectRequest): Record<string, string[]> => ({
  ...validateSubjectExport(m),
  ...(m.reason.trim()
    ? {}
    : { reason: ['Say why you delete this data, for example the request number.'] }),
})

/** One metric of the metric builder. The first row is the primary metric. */
export class MetricRow {
  @tracked id: string
  @tracked event: string
  @tracked aggregate: Metric['aggregate']
  @tracked property: string
  @tracked windowDays: string
  @tracked direction: Metric['direction']
  constructor(m: Partial<Metric> = {}) {
    this.id = m.id ?? ''
    this.event = m.event ?? ''
    this.aggregate = m.aggregate ?? 'conversion'
    this.property = m.property ?? ''
    this.windowDays = String(m.windowDays ?? 7)
    this.direction = m.direction ?? 'increase'
  }

  toMetric(): Metric {
    return {
      id: this.id.trim(),
      event: this.event.trim(),
      aggregate: this.aggregate,
      ...(this.aggregate === 'sum' ? { property: this.property.trim() } : {}),
      windowDays: Number(this.windowDays),
      direction: this.direction,
    }
  }
}

/** The problems of the metric rows, in words that say what to do. */
export function metricProblems(rows: MetricRow[]): string[] {
  const found = new Set<string>()
  if (rows.length === 0) found.add('Add a primary metric.')
  const ids = rows.map(r => r.id.trim())
  if (ids.some(id => !id)) found.add('Give each metric an id.')
  if (new Set(ids).size !== ids.length) found.add('Give each metric its own id.')
  for (const row of rows) {
    const name = row.id.trim() || 'with no id'
    if (!row.event.trim()) found.add(`Metric ${name}: type the event name.`)
    if (row.aggregate === 'sum' && !row.property.trim())
      found.add(`Metric ${name}: type the property to sum.`)
    const days = Number(row.windowDays)
    if (!Number.isInteger(days) || days < 1 || days > 90)
      found.add(`Metric ${name}: use a window of 1 to 90 days.`)
  }
  return [...found]
}

/** The experiment form. */
export class ExperimentDraft {
  @tracked key = ''
  @tracked flag = ''
  @tracked control = ''
  /** The treatment variations, separated by commas. */
  @tracked treatments = ''
  @tracked minimumEffect = ''
  @tracked metrics: MetricRow[] = [new MetricRow()]
  @tracked start = true
  @tracked reason = ''

  toExperiment(now = new Date()): Experiment {
    const [primary, ...guardrails] = this.metrics.map(m => m.toMetric())
    return {
      key: this.key.trim(),
      flag: this.flag.trim(),
      control: this.control.trim(),
      treatments: list(this.treatments),
      primary: primary!,
      guardrails,
      minimumEffect: Number(this.minimumEffect),
      status: this.start ? 'running' : 'draft',
      ...(this.start ? { startedAt: now.toISOString() } : {}),
    }
  }
}

export const validateExperiment = (m: ExperimentDraft): Record<string, string[]> => {
  const errors: Record<string, string[]> = {}
  if (!/^[a-z0-9][a-z0-9_.-]*$/.test(m.key))
    errors.key = ['Use lowercase letters, digits and . _ - (for example blue-button).']
  if (!m.flag.trim()) errors.flag = ['Type the key of a variant flag.']
  if (!m.control.trim()) errors.control = ['Type the control variation.']
  if (list(m.treatments).length === 0) errors.treatments = ['Type one treatment variation or more.']
  if (!(Number(m.minimumEffect) > 0))
    errors.minimumEffect = ['Type the smallest effect that matters, above 0.']
  const rows = metricProblems(m.metrics)
  if (rows.length) errors.metrics = rows
  if (!m.reason.trim())
    errors.reason = ['Say why you run this experiment. It goes in the audit log.']
  return errors
}

/** The state form of an issue. */
export class IssueStatusDraft {
  /** `null` when the user clears the select. */
  @tracked state: IssueState | null
  /** For `resolved`: the release with the fix. */
  @tracked release = ''
  @tracked reason = ''
  constructor(state: IssueState = 'resolved') {
    this.state = state
  }
}

export const validateIssueStatus = (m: IssueStatusDraft): Record<string, string[]> => {
  const errors: Record<string, string[]> = {}
  if (!m.state) errors.state = ['Choose a state.']
  if (m.release.trim() && m.state !== 'resolved')
    errors.release = ['Clear the release. Only a resolved issue has a release with the fix.']
  if (!m.reason.trim()) errors.reason = ['Say why the state changes. It goes in the audit log.']
  return errors
}

/** The upload form of one source map. */
export class SourceMapDraft {
  @tracked release = ''
  @tracked file = ''
  @tracked map = ''
  @tracked reason = ''
}

export const validateSourceMap = (m: SourceMapDraft): Record<string, string[]> => {
  const errors: Record<string, string[]> = {}
  if (!m.release.trim())
    errors.release = ['Type the release, as the RUM sends it (for example 1.4.2).']
  if (!m.file.trim() || /^[a-z][a-z0-9+.-]*:|^\/|[?#]/i.test(m.file.trim()))
    errors.file = [
      'Type the path of the minified file, with no host and no leading / (for example assets/app-3f9a2c1d.js).',
    ]
  let doc: { version?: unknown; mappings?: unknown } | null = null
  try {
    doc = JSON.parse(m.map) as { version?: unknown; mappings?: unknown }
  } catch {
    doc = null
  }
  if (doc?.version !== 3 || typeof doc.mappings !== 'string')
    errors.map = ['Paste the .js.map file: a version 3 source map.']
  if (!m.reason.trim()) errors.reason = ['Say why you upload this map. It goes in the audit log.']
  return errors
}

/** The trace search form. A search is not a write, so it has no reason. */
export class TraceSearch {
  @tracked name: string
  @tracked service: string
  @tracked minDurationMs: string
  @tracked errors: boolean
  constructor(
    q: { name?: string; service?: string; minDurationMs?: string; errors?: boolean } = {},
  ) {
    this.name = q.name ?? ''
    this.service = q.service ?? ''
    this.minDurationMs = q.minDurationMs ?? ''
    this.errors = q.errors ?? false
  }

  toQuery() {
    return {
      name: this.name.trim(),
      service: this.service.trim(),
      minDurationMs: this.minDurationMs.trim(),
      errors: this.errors,
    }
  }
}

export const validateTraceSearch = (m: TraceSearch): Record<string, string[]> => {
  const min = m.minDurationMs.trim()
  return min && !(Number(min) >= 0)
    ? { minDurationMs: ['Type a number of milliseconds, 0 or more, or leave it empty.'] }
    : {}
}

/** The log search form. */
export class LogSearch {
  @tracked q: string
  constructor(q = '') {
    this.q = q
  }
}

export const validateLogSearch = (m: LogSearch): Record<string, string[]> =>
  m.q.length > 200 ? { q: ['Use 200 characters or fewer.'] } : {}
