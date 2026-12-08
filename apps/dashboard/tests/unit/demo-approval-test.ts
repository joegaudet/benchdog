import { module, test } from 'qunit'

import { demoFetch } from 'benchdog-dashboard/demo'

const BASE = 'http://benchdog.demo/api'

const get = async (send: (url: string, init: RequestInit) => Promise<Response>, path: string) =>
  (await (await send(`${BASE}${path}`, { method: 'GET' })).json()) as Record<string, unknown>

// WI-10 of the console workspace PRD: the demo shows the Approvals flow with one real request.
module('Unit | demo approval', function () {
  test('production is protected, and one change waits there for a second person', async function (assert) {
    const send = await demoFetch(BASE)
    const { environments } = (await get(send, '/environments')) as {
      environments: { name: string; protected: boolean }[]
    }
    assert.deepEqual(
      environments.map(e => `${e.name} ${e.protected}`),
      ['staging false', 'production true'],
    )
    const { approvals } = (await get(send, '/environments/production/approvals')) as {
      approvals: {
        requestedBy: string
        state: string
        change: { kind: string; flag: { key: string } }
      }[]
    }
    assert.deepEqual(
      approvals.map(a => `${a.state} ${a.requestedBy} ${a.change.kind} ${a.change.flag.key}`),
      ['pending ana putFlag new-checkout'],
    )
  })
})
