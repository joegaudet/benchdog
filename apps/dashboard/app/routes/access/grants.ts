import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../../services/api.ts'

export default class AccessGrantsRoute extends Route {
  @service declare api: ApiService

  model() {
    return this.api.authzGrants()
  }
}
