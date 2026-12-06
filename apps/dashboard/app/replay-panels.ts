import type { ReplayClock } from './replay-clock.ts'
import type { ReplayRow } from './replay-index.ts'

/** The arguments that each panel of the inspector gets: the clock, the selection, the follow. */
export interface PanelArgs {
  clock: ReplayClock
  /** The id of the selected row (the `row` query param), or `''`. */
  selected: string
  /** "Follow playback": the list scrolls to the current row. */
  follow: boolean
  onSelect: (row: ReplayRow) => void
  /** The user scrolled the list: "Follow playback" turns off. */
  onUserScroll: () => void
}

/** The index of the last row at or before the time, or -1. */
export function currentIndex(rows: readonly ReplayRow[], time: number): number {
  let at = -1
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]!.time <= time) at = i
    else break
  }
  return at
}

/**
 * The tone of a row at the time of the clock (FR-6): `selected`, `current` (the last row at or
 * before the playhead), `past`, or `future` (after the playhead: grey).
 */
export function rowTone(rows: readonly ReplayRow[], time: number, selected: string) {
  const current = rows[currentIndex(rows, time)]
  return (row: ReplayRow): string => {
    if (row.id === selected) return 'selected'
    if (row === current) return 'current'
    return row.time > time ? 'future' : 'past'
  }
}
