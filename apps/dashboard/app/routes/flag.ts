import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class FlagRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  async model({ key }: { key: string }) {
    const env = this.session.environment
    const [{ flag, etag }, audit] = await Promise.all([
      this.api.flag(env, key),
      this.api.audit(env, { flag: key, limit: 20 }),
    ])
    return { flag, etag, entries: audit.entries }
  }
}
