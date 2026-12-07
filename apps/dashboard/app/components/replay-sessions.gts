import type { TOC } from '@ember/component/template-only'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import type { ReplaySummary } from '@benchdog-ts/core'

import DataGrid from './data-grid.gts'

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

export const time = (iso: unknown) => `${String(iso).slice(0, 10)} ${String(iso).slice(11, 19)}`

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

export const clock = (ms: unknown) => {
  const s = Math.round(Number(ms) / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
const replay = (r: SessionRow) => r.replayId
const person = (r: SessionRow) => r.person
const entryUrl = (r: SessionRow) => r.entryUrl
const start = (r: SessionRow) => r.start
const durationMs = (r: SessionRow) => r.durationMs
const pages = (r: SessionRow) => r.pages
const signals = (r: SessionRow) => r.signals
const device = (r: SessionRow) => r.device
const rowId = (r: SessionRow) => r.id
const children = (r: SessionRow) => r.children

/** `selected` for the row in the inspector. */
const toneOf = (selected: string | undefined) => (r: SessionRow) =>
  selected && r.id === selected ? 'selected' : undefined

/**
 * The sessions of the replays as a grid: a session with more than one page load opens (FR-14).
 * The person links to the row in the inspector of the Replays page (console WI-4).
 */
const ReplaySessions: TOC<{
  Element: HTMLDivElement
  Args: {
    replays: readonly ReplaySummary[]
    /** The id of the row in the inspector, or `''`. */
    selected?: string
    onSelect?: (id: string) => void
  }
}> = <template>
  <DataGrid
    @label="Replays"
    @rows={{sessionRows @replays}}
    @rowId={{rowId}}
    @subRows={{children}}
    @maxRows={{15}}
    @onRowActivate={{@onSelect}}
    @rowTone={{toneOf @selected}}
    ...attributes
    as |g|
  >
    {{! The play link of a row: it opens the replay page. }}
    <g.Column @id="play" @label="Play" @value={{replay}} @minSize={{80}}>
      <:cell as |c|><LinkTo @route="replay" @model={{c.data.replayId}} @query={{hash t=null tab=null row=null at=null}} aria-label={{c.data.playLabel}} data-test-play-link>▶ Play</LinkTo></:cell>
    </g.Column>
    <g.Column @id="person" @label="Person" @value={{person}} @flex={{2}} @minSize={{120}}>
      <:cell as |c|><LinkTo @route="replays" @query={{hash sel=c.data.id}} class="bd-mono">{{c.text}}</LinkTo></:cell>
    </g.Column>
    <g.Column @id="url" @label="Entry URL" @value={{entryUrl}} @flex={{3}} @minSize={{180}} @cellKind="cheap">
      <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
    </g.Column>
    <g.Column @id="start" @label="Start" @value={{start}} @format={{time}} @sortable={{true}} @minSize={{168}} />
    <g.Column @id="duration" @label="Duration" @value={{durationMs}} @format={{clock}} @sortable={{true}} @align="end" @minSize={{96}} />
    <g.Column @id="pages" @label="Pages" @value={{pages}} @align="end" @minSize={{72}} />
    <g.Column @id="signals" @label="Signals" @value={{signals}} @flex={{2}} @minSize={{160}} />
    <g.Column @id="device" @label="Device" @value={{device}} @minSize={{140}} />
  </DataGrid>
</template>

export default ReplaySessions
