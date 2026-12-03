import { tracked } from '@glimmer/tracking'
import { DETECTORS, checkPattern } from '@benchdog-ts/core'
import type { Detector, EventsFile, ObserveRules, RedactRule } from '@benchdog-ts/core'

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
