import type { PlayContext } from '@jig-ts/harnessed'

import IssueList from 'benchdog-dashboard/components/issue-list'
import type { Issue } from 'benchdog-dashboard/services/api'
import { IssueListHarness } from '../harnesses/observe.ts'

const issue = (print: string, state: Issue['state'], type: string, message: string, count: number, releases: string[]): Issue => ({
  fingerprint: print.repeat(64),
  type,
  message,
  count,
  firstSeen: '2026-12-01T09:00:00.000000000Z',
  lastSeen: '2026-12-03T10:15:00.000000000Z',
  releases: releases.map(release => ({ release, firstSeen: '2026-12-01T09:00:00.000000000Z', lastSeen: '2026-12-03T10:15:00.000000000Z' })),
  state,
  status: null,
})

const issues: Issue[] = [
  issue('a', 'regressed', 'TypeError', "Cannot read properties of undefined (reading 'id')", 42, ['1.4.1', '1.4.2']),
  issue('b', 'open', 'RangeError', 'Invalid page number', 3, ['1.4.2']),
  issue('c', 'ignored', 'AbortError', 'The user aborted a request', 118, []),
]

export const story = {
  name: 'Observe/Issue list',
  parameters: { order: 5 },
  harness: IssueListHarness,
  play: async ({ env }: PlayContext<IssueListHarness>) => {
    const view = new IssueListHarness(env)
    await view
      .rows()
      .should.eql([
        "regressed TypeError Cannot read properties of undefined (reading 'id') 42 <time> 1.4.1, 1.4.2",
        'open RangeError Invalid page number 3 <time> 1.4.2',
        'ignored AbortError The user aborted a request 118 <time>',
      ])
    await view.grid('Issues').sortBy('Events')
    await view.grid('Issues').column('events').should.eql(['3', '42', '118'])
  },
}

export const template = <template><IssueList @issues={{issues}} /></template>
