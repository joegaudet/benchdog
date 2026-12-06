import Route from '@ember/routing/route'
import { service } from '@ember/service'

import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

const DAYS = [1, 7, 14]

export default class CodeRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  queryParams = { file: { refreshModel: true }, days: { refreshModel: true } }

  /** The files with telemetry, or the lines of the file, in the range (FR-18). */
  async model({ file, days }: { file?: string; days?: string }) {
    const env = this.session.environment
    const n = DAYS.includes(Number(days)) ? Number(days) : 7
    const [data, code] = await Promise.all([
      this.api.code(env, { ...(file ? { file } : {}), days: n }),
      this.api.releaseCodes(env).catch(() => null),
    ])
    return { ...data, days: n, code }
  }
}
