import Route from '@ember/routing/route'
import { service } from '@ember/service'

import { ApiError } from '../services/api.ts'
import type ApiService from '../services/api.ts'
import type { ReplayData } from '../services/api.ts'
import type SessionService from '../services/session.ts'
import { ReplayClock } from '../replay-clock.ts'
import { ReplayIndex } from '../replay-index.ts'
import type ReplayController from '../controllers/replay.ts'

/** The model of the replay page: the replay and the one clock of the page, or `missing`. */
export type ReplayModel =
  ({ gone: false; clock: ReplayClock } & ReplayData) | { gone: true; replayId: string }

/**
 * The time to open a replay at (FR-5): `t` (seconds of replay time), or 5 s before `at` (an ISO
 * time, from "Watch the replay"). A time that is not a number or is after the end gives 0.
 */
export function openingTime(index: ReplayIndex, t: string, at: string): number {
  if (at) {
    const ms = Date.parse(at)
    const time = ms - index.start - 5000
    if (Number.isFinite(time) && time >= 0 && time <= index.duration) return time
    if (Number.isFinite(time) && time < 0 && ms >= index.start) return 0
  }
  if (t === '') return 0
  const seconds = Number(t)
  if (!Number.isFinite(seconds) || seconds < 0 || seconds * 1000 > index.duration) return 0
  return seconds * 1000
}

/** Set by "Play the next page load": the next replay opens and plays (FR-13). */
let playOnOpen = false

/** The next replay that opens plays at once. */
export function playNextOnOpen(): void {
  playOnOpen = true
}

export default class ReplayRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  queryParams = { t: { refreshModel: true }, at: { refreshModel: true } }

  async model({ replay_id }: { replay_id: string }): Promise<ReplayModel> {
    try {
      const data = await this.api.replay(this.session.environment, replay_id)
      const clock = new ReplayClock(new ReplayIndex(data.events, data.gaps ?? []))
      return { gone: false, clock, ...data }
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return { gone: true, replayId: replay_id }
      throw e
    }
  }

  setupController(controller: ReplayController, model: ReplayModel, transition: unknown) {
    super.setupController(controller, model, transition as never)
    if (model.gone) return
    model.clock.time = openingTime(model.clock.index, controller.t, controller.at)
    // A link with a row and no tab (from the trace page) opens the tab of the row (FR-16).
    if (controller.row && !controller.tab) {
      const index = model.clock.index
      const has = (rows: { id: string }[]) => rows.some(r => r.id === controller.row)
      controller.tab = has(index.network)
        ? 'network'
        : has(index.errors)
          ? 'errors'
          : has(index.activity)
            ? 'activity'
            : ''
    }
    model.clock.playing = playOnOpen
    playOnOpen = false
  }
}
