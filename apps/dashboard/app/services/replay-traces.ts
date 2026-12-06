import Service, { service } from '@ember/service'
import { tracked } from '@glimmer/tracking'
import { waitForPromise } from '@ember/test-waiters'

import type ApiService from './api.ts'
import type SessionService from './session.ts'

/** The time that the backend keeps a trace (BENCHDOG_OBSERVE_PLAN.md, "Retention"). */
export const TRACE_DAYS = 14

/**
 * The traces of the open replay that the backend kept (FR-16). An inspector row with a trace id
 * links to the trace page only when the trace is here.
 */
export default class ReplayTracesService extends Service {
  @service declare api: ApiService
  @service declare session: SessionService
  @tracked replayId = ''
  @tracked kept: ReadonlySet<string> | null = null

  /** Loads the kept traces of a replay, one time for each replay. */
  load(replayId: string): void {
    if (this.replayId === replayId) return
    this.replayId = replayId
    this.kept = null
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
