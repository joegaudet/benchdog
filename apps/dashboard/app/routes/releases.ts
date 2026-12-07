import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class ReleasesRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /**
   * `releases` is `null` when the backend keeps no source maps, and `code` is `null` when it keeps
   * no Observe config.
   */
  async model() {
    const env = this.session.environment
    const [releases, code] = await Promise.all([
      this.api.sourceMapReleases(env),
      this.api.releaseCodes(env),
    ])
    return { releases, code }
  }
}
