import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { MemoryStore } from '@benchdog-ts/core'
import type { ClientPayload, ObserveRules } from '@benchdog-ts/core'
import { it } from 'vitest'

import { createAdminApi } from '../src/index.js'

/** `GET /client` of an admin API, as a harness. No method uses a driver or the host. */
class ClientRouteHarness extends ComponentHarness {
  static create(observeRules?: ObserveRules): ClientRouteHarness {
    const harness = new ClientRouteHarness({ driver: 'none' })
    harness.handle = createAdminApi({
      store: new MemoryStore(),
      environments: [{ name: 'production' }],
      authenticate: () => ({ id: 'alice' }),
      roleFor: () => 'admin',
      ...(observeRules ? { observeRules } : {}),
    })
    return harness
  }

  handle: (request: Request) => Promise<Response> = () => Promise.reject(new Error('No API'))

  /** The `rules` field of the client payload, or `null` when it is not there. */
  async rules(): Promise<ObserveRules | null> {
    const payload = (await (
      await this.handle(new Request('http://x/client'))
    ).json()) as ClientPayload
    return payload.rules ?? null
  }
}
Harness({ host: testId('benchdog-client-route') as Selector })(
  ClientRouteHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

const rules: ObserveRules = {
  salt: 's3cret',
  redact: [{ id: 'secrets', keys: ['password'], action: 'drop' }],
  unmask: ['[data-test-price]'],
}

it('serves the Observe rules in the client payload', async () => {
  await ClientRouteHarness.create(rules).rules().should.eql(rules)
})

it('leaves out the rules when the host gives none', async () => {
  await ClientRouteHarness.create().rules().should.be.null()
})
