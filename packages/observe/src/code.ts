// The parts of the code queries (FR-18 of the code links PRD) that both stores share.
import { MAX_FACET_DURATIONS, readFrames } from '@benchdog-ts/core'
import type { CodeFile, FrameContext } from '@benchdog-ts/core'

/** `true` when the code file of a record is the file of a query, or ends with `/` and it. */
export const fileMatches = (codeFile: string, file: string): boolean =>
  codeFile === file || codeFile.endsWith(`/${file}`)

/** The context lines of the frame of a file and a line in a `benchdog.frames` value, or none. */
export function lineContext(
  frames: string | undefined,
  file: string,
  line: number,
): FrameContext | undefined {
  const frame = readFrames(frames).find(f => f.file === file && f.line === line && f.context)
  return frame?.context ?? undefined
}

/** The files with the most errors first, then the most spans, then by file and service. */
export const byErrorsAndSpans = (a: CodeFile, b: CodeFile): number =>
  b.errors - a.errors ||
  b.spans - a.spans ||
  (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
  (a.service < b.service ? -1 : a.service > b.service ? 1 : 0)

/** At most {@link MAX_FACET_DURATIONS} of the sorted durations, evenly spaced. */
export function durationSample(sorted: number[]): number[] {
  if (sorted.length <= MAX_FACET_DURATIONS) return sorted
  const step = sorted.length / MAX_FACET_DURATIONS
  return Array.from({ length: MAX_FACET_DURATIONS }, (_, i) => sorted[Math.floor(i * step)]!)
}
