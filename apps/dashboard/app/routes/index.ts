import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class IndexRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  async model() {
    const env = this.session.environment
    const [{ set }, usage] = await Promise.all([this.api.flagSet(env), this.api.usage(env)])
    return {
      flags: Object.values(set.flags).sort((a, b) => a.key.localeCompare(b.key)),
      usage,
      // The rules in the inspector name segments.
      segments: Object.keys(set.segments ?? {}).sort(),
    }
  }
}
