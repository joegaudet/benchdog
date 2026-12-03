import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class ReleasesRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  /** `releases` is `null` when the backend keeps no source maps. */
  async model() {
    return { releases: await this.api.sourceMapReleases(this.session.environment) }
  }
}
