import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class ExperimentRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  async model({ key }: { key: string }) {
    const env = this.session.environment
    const [experiments, results] = await Promise.all([
      this.api.experiments(env),
      this.api.experimentResults(env, key),
    ])
    return { experiment: experiments.find(e => e.key === key)!, results }
  }
}
