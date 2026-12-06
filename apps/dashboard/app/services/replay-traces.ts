import Service, { service } from '@ember/service'
import { tracked } from '@glimmer/tracking'
import { waitForPromise } from '@ember/test-waiters'

import type ApiService from './api.ts'
import type SessionService from './session.ts'

/** The time that the backend keeps a trace (BENCHDOG_OBSERVE_PLAN.md, "Retention"). */
export const TRACE_DAYS = 14

const SHOWN_KEY = 'benchdog.replay.trace'

/** The browser storage, or `null` when it fails (a private window, blocked site data). */
const storage = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** A trace in the panel beside the replay (FR-18), at a span. */
export interface OpenedTrace {
  traceId: string
  spanId: string
}

/**
 * The traces of the open replay that the backend kept (FR-16). An inspector row with a trace id
 * opens its trace only when the trace is here.
 *
 * It also has the state of the trace panel beside the replay (FR-18): `shown` (the browser keeps
 * it, and it is off at first) and `opened`, the trace and the span in the panel.
 */
export default class ReplayTracesService extends Service {
  @service declare api: ApiService
  @service declare session: SessionService
  @tracked replayId = ''
  @tracked kept: ReadonlySet<string> | null = null
  @tracked shown = readShown()
  @tracked opened: OpenedTrace | null = null

  /** Shows or hides the trace panel, and keeps the choice in the browser. */
  setShown(on: boolean): void {
    this.shown = on
    try {
      storage()?.setItem(SHOWN_KEY, String(on))
    } catch {
      // No storage: the choice does not stay.
    }
  }

  /** Opens a trace in the panel at a span, and shows the panel ("Open trace", FR-18). */
  open(traceId: string, spanId: string): void {
    this.opened = { traceId, spanId }
    if (!this.shown) this.setShown(true)
  }

  /** A row selection: the panel follows the row, not the trace that "Open trace" chose (FR-9). */
  follow(): void {
    this.opened = null
  }

  /** Selects another span of the trace in the panel. */
  select(spanId: string): void {
    if (this.opened) this.opened = { ...this.opened, spanId }
  }

  /** Loads the kept traces of a replay, one time for each replay. */
  load(replayId: string): void {
    if (this.replayId === replayId) return
    this.replayId = replayId
    this.kept = null
    this.opened = null
    // A new test or a new tab reads the stored choice again.
    this.shown = readShown()
    void waitForPromise(
      this.api
        .replayTraces(this.session.environment, replayId)
        .catch(() => [] as string[])
        .then(ids => {
          if (this.replayId === replayId) this.kept = new Set(ids)
        }),
    )
  }

  /** `true` when the trace is kept and younger than the retention. `start` is in ms. */
  isKept(traceId: string, start: number): boolean {
    if (Date.now() - start > TRACE_DAYS * 86_400_000) return false
    return this.kept?.has(traceId) ?? false
  }
}

declare module '@ember/service' {
  interface Registry {
    'replay-traces': ReplayTracesService
  }
}

function readShown(): boolean {
  try {
    return storage()?.getItem(SHOWN_KEY) === 'true'
  } catch {
    return false
  }
}
