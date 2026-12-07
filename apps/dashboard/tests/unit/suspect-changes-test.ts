import { module, test } from 'qunit'
import type { AuditEntry } from '@benchdog-ts/core'

import { suspectChanges, suspectIssues } from 'benchdog-dashboard/suspect-changes'

const entry = (
  seq: number,
  at: string,
  action: AuditEntry['action'],
  flag?: string,
): AuditEntry => ({
  seq,
  at,
  environment: 'production',
  ...(flag ? { flag } : {}),
  action,
  actor: { id: 'ana' },
  source: 'dashboard',
  prevHash: '',
  hash: '',
})

const issue = (fingerprint: string, firstSeen: string) => ({ fingerprint, firstSeen })

const AUDIT: AuditEntry[] = [
  entry(1, '2026-12-07T12:00:00.000Z', 'flag.update', 'search-v2'),
  entry(2, '2026-12-07T13:30:00.000Z', 'segment.update'),
  entry(3, '2026-12-07T13:50:00.000Z', 'flag.update', 'dark-mode'),
  entry(4, '2026-12-07T14:02:00.000Z', 'flag.update', 'new-checkout'),
  entry(5, '2026-12-07T14:20:00.000Z', 'flag.update', 'pricing-page'),
]

// The console workspace PRD, FR-7: flag changes in the 60 minutes before an issue was first seen.
module('Unit | suspect changes', function () {
  test('gives the flag changes in the 60 minutes before the first event, newest first', function (assert) {
    const changes = suspectChanges(issue('a', '2026-12-07T14:14:00.000000000Z'), AUDIT)
    assert.deepEqual(
      changes.map(c => c.flag),
      ['new-checkout', 'dark-mode'],
      'not the segment change, not the change after the first event, not the change 2 h before',
    )
  })

  test('takes a change at the minute of the first event, and none at all with no flag change', function (assert) {
    assert.deepEqual(
      suspectChanges(issue('a', '2026-12-07T14:02:00.000Z'), AUDIT).map(c => c.seq),
      [4, 3],
    )
    assert.deepEqual(suspectChanges(issue('a', '2026-12-07T10:00:00.000Z'), AUDIT), [])
    assert.deepEqual(suspectChanges(issue('a', 'not a time'), AUDIT), [])
  })

  test('the window can change', function (assert) {
    assert.deepEqual(
      suspectChanges(issue('a', '2026-12-07T14:14:00.000Z'), AUDIT, 15).map(c => c.flag),
      ['new-checkout'],
    )
  })

  test('gives the issues first seen in the 60 minutes after the last change of a flag', function (assert) {
    const issues = [
      issue('before', '2026-12-07T14:00:00.000000000Z'),
      issue('after', '2026-12-07T14:14:00.000000000Z'),
      issue('late', '2026-12-07T15:30:00.000000000Z'),
    ]
    assert.deepEqual(
      suspectIssues('new-checkout', AUDIT, issues).map(i => i.fingerprint),
      ['after'],
    )
    assert.deepEqual(suspectIssues('no-such-flag', AUDIT, issues), [])
  })
})
