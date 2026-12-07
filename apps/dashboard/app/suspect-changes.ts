import type { AuditEntry } from '@benchdog-ts/core'

/** The default window, in minutes, between a flag change and the first event of an issue. */
export const SUSPECT_MINUTES = 60

/**
 * A time in milliseconds. Observe gives nanoseconds (`…00.000000000Z`), which `Date.parse` does
 * not read in each browser, so the fraction is cut to milliseconds first. `NaN` for a bad time.
 */
function ms(iso: string): number {
  return Date.parse(iso.replace(/(\.\d{3})\d+(?=Z|[+-]\d\d:?\d\d$)/, '$1'))
}

const flagChanges = (audit: readonly AuditEntry[]) =>
  audit.filter(e => e.flag && e.action.startsWith('flag.'))

/**
 * The flag changes of the audit log in the `minutes` before the first event of an issue, newest
 * first (the console workspace PRD, FR-7). They show when, not why: a change is a lead to check.
 */
export function suspectChanges(
  issue: { firstSeen: string },
  audit: readonly AuditEntry[],
  minutes = SUSPECT_MINUTES,
): AuditEntry[] {
  const seen = ms(issue.firstSeen)
  if (Number.isNaN(seen)) return []
  const from = seen - minutes * 60_000
  return flagChanges(audit)
    .filter(e => {
      const at = ms(e.at)
      return at >= from && at <= seen
    })
    .sort((a, b) => b.seq - a.seq)
}

/**
 * The issues first seen in the `minutes` after the last change of `flag` (FR-7 and FR-8): the
 * issues that name this flag as a suspect change.
 */
export function suspectIssues<T extends { firstSeen: string }>(
  flag: string,
  audit: readonly AuditEntry[],
  issues: readonly T[],
  minutes = SUSPECT_MINUTES,
): T[] {
  const last = flagChanges(audit)
    .filter(e => e.flag === flag)
    .sort((a, b) => b.seq - a.seq)[0]
  if (!last) return []
  const from = ms(last.at)
  const to = from + minutes * 60_000
  return issues.filter(i => {
    const seen = ms(i.firstSeen)
    return seen >= from && seen <= to
  })
}
