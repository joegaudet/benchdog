import type { TOC } from '@ember/component/template-only'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import type { ReplaySummary } from '@benchdog-ts/core'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'

import DataGrid from './data-grid.gts'
import type { DataColumn } from './data-grid.gts'

/** One row of the list: a session, or one page load of a session (FR-14). */
export interface SessionRow {
  id: string
  /** The replay that "Play" opens: the first page load of a session, or the page load. */
  replayId: string
  person: string
  entryUrl: string
  start: string
  durationMs: number
  pages: number
  signals: string
  device: string
  /** The name of the play link of the row. */
  playLabel: string
  children?: SessionRow[]
}

const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 19)}`

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const signalText = (r: { errors: number; failedRequests: number; rageClicks: number; deadClicks: number }) =>
  [
    r.errors ? plural(r.errors, 'error') : '',
    r.failedRequests ? plural(r.failedRequests, 'failed request') : '',
    r.rageClicks ? plural(r.rageClicks, 'rage click') : '',
    r.deadClicks ? plural(r.deadClicks, 'dead click') : '',
  ]
    .filter(Boolean)
    .join(' · ')

const duration = (r: ReplaySummary) => Math.max(0, Date.parse(r.end) - Date.parse(r.start))

const pageRow = (r: ReplaySummary, inSession = false): SessionRow => ({
  id: r.replayId,
  replayId: r.replayId,
  person: r.userId || r.anonymousId || 'anonymous',
  entryUrl: r.entryUrl,
  start: r.start,
  durationMs: duration(r),
  pages: 1,
  signals: signalText(r),
  device: r.device,
  playLabel: inSession
    ? `Play page load ${r.pageLoad} of ${r.userId || r.anonymousId || 'anonymous'}`
    : `Play the replay of ${r.userId || r.anonymousId || 'anonymous'} at ${time(r.start)}`,
})

/**
 * The replays grouped into sessions: one row for each session, the newest first. A session with
 * more than one page load has a row for each page load under it.
 */
export function sessionRows(replays: readonly ReplaySummary[]): SessionRow[] {
  const groups = new Map<string, ReplaySummary[]>()
  for (const r of replays) {
    const key = r.sessionId || `replay:${r.replayId}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  const rows: SessionRow[] = []
  for (const [key, list] of groups) {
    const loads = [...list].sort((a, b) => a.pageLoad - b.pageLoad || (a.start < b.start ? -1 : 1))
    const first = loads[0]!
    if (loads.length === 1) {
      rows.push(pageRow(first))
      continue
    }
    const start = loads.reduce((s, r) => (r.start < s ? r.start : s), first.start)
    const end = loads.reduce((e, r) => (r.end > e ? r.end : e), first.end)
    const sum = (f: (r: ReplaySummary) => number) => loads.reduce((n, r) => n + f(r), 0)
    rows.push({
      id: key,
      replayId: first.replayId,
      person: first.userId || first.anonymousId || 'anonymous',
      entryUrl: first.entryUrl,
      start,
      durationMs: Date.parse(end) - Date.parse(start),
      pages: loads.length,
      signals: signalText({
        errors: sum(r => r.errors),
        failedRequests: sum(r => r.failedRequests),
        rageClicks: sum(r => r.rageClicks),
        deadClicks: sum(r => r.deadClicks),
      }),
      device: first.device,
      playLabel: `Play the session of ${first.userId || first.anonymousId || 'anonymous'} at ${time(start)}`,
      children: loads.map(r => pageRow(r, true)),
    })
  }
  return rows.sort((a, b) => (a.start > b.start ? -1 : a.start < b.start ? 1 : 0))
}

const clock = (ms: unknown) => {
  const s = Math.round(Number(ms) / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
const sessionOf = (row: GridRow) => row.original as SessionRow

/** The play link of a row: it opens the replay page. */
const PlayCell: TOC<LatticeCellSignature> = <template>
  {{#let (sessionOf @row) as |s|}}
    <LinkTo @route="replay" @model={{s.replayId}} @query={{hash t=null tab=null row=null at=null}} aria-label={{s.playLabel}} data-test-play-link>▶ Play</LinkTo>
  {{/let}}
</template>

const columns: DataColumn<SessionRow>[] = [
  { id: 'play', header: 'Play', value: r => r.replayId, cell: PlayCell, minSize: 80, sort: false },
  { id: 'person', header: 'Person', value: r => r.person, mono: true, flex: 2, minSize: 120, sort: false },
  { id: 'url', header: 'Entry URL', value: r => r.entryUrl, mono: true, flex: 3, minSize: 180, sort: false },
  { id: 'start', header: 'Start', value: r => r.start, format: time, minSize: 168 },
  { id: 'duration', header: 'Duration', value: r => r.durationMs, format: clock, align: 'end', minSize: 96 },
  { id: 'pages', header: 'Pages', value: r => r.pages, align: 'end', minSize: 72, sort: false },
  { id: 'signals', header: 'Signals', value: r => r.signals, flex: 2, minSize: 160, sort: false },
  { id: 'device', header: 'Device', value: r => r.device, minSize: 140, sort: false },
]
const rowId = (r: SessionRow) => r.id
const children = (r: SessionRow) => r.children

/** The sessions of the replays as a grid: a session with more than one page load opens (FR-14). */
const ReplaySessions: TOC<{ Element: HTMLDivElement; Args: { replays: readonly ReplaySummary[] } }> = <template>
  <DataGrid @label="Replays" @rows={{sessionRows @replays}} @columns={{columns}} @rowId={{rowId}} @subRows={{children}} @maxRows={{15}} ...attributes />
</template>

export default ReplaySessions
