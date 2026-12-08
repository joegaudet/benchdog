import Route from '@ember/routing/route'
import { service } from '@ember/service'

import { subjectOf } from '../approval-diff.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

export default class FlagRoute extends Route {
  @service declare api: ApiService
  @service declare session: SessionService

  async model({ key }: { key: string }) {
    const env = this.session.environment
    const [{ flag, etag }, { set }, audit, references, audience, approvals] = await Promise.all([
      this.api.flag(env, key),
      this.api.flagSet(env),
      this.api.audit(env, { flag: key, limit: 20 }),
      // The references are optional. A failure must not hide the flag and its kill switch.
      this.api.references().catch(() => 'failed' as const),
      // The audience is optional also: without it, the form takes ids and group names as text.
      this.session.audience ? this.api.audience(env).catch(() => null) : null,
      // The pending pill. It is optional: a failure must not hide the flag.
      this.api.approvals(env).catch(() => []),
    ])
    return {
      flag,
      etag,
      segments: Object.keys(set.segments ?? {}).sort(),
      entries: audit.entries,
      references,
      audience,
      pending: approvals.filter(a => a.change.kind.endsWith('Flag') && subjectOf(a.change) === key)
        .length,
    }
  }
}
