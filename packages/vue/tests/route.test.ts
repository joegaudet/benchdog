import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { it } from 'vitest'

import { instrumentRouter } from '../src/index.js'

type Route = { name?: string | null; path: string }

/** A router with the two hooks, and a RUM core that keeps the calls, as a harness. */
class RouterHarness extends ComponentHarness {
  static create(): RouterHarness {
    const harness = new RouterHarness({ driver: 'none' })
    instrumentRouter(harness.router, {
      route: (to, from) => {
        harness.calls.push(`route ${from ?? '-'} -> ${to}`)
        return () => void harness.calls.push(`end ${to}`)
      },
    })
    return harness
  }

  calls: string[] = []
  before: ((to: Route, from: Route) => void)[] = []
  after: ((to: Route) => void)[] = []
  current: Route = { path: '/' }
  router = {
    beforeEach: (g: (to: Route, from: Route) => void) => (this.before.push(g), () => {}),
    afterEach: (h: (to: Route) => void) => (this.after.push(h), () => {}),
  }

  async navigate(to: Route): Promise<string[]> {
    for (const g of this.before) g(to, this.current)
    this.current = to
    for (const h of this.after) h(to)
    return [...this.calls]
  }
}
Harness({ host: testId('vue-router') as Selector })(
  RouterHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

it('instrumentRouter makes a route span from beforeEach to afterEach', async () => {
  const router = RouterHarness.create()
  await router.navigate({ name: 'home', path: '/' })
  await router
    .navigate({ name: 'cart', path: '/cart' })
    .should.eql(['route - -> home', 'end home', 'route home -> cart', 'end cart'])
})
