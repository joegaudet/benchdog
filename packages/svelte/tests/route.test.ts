import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { writable } from 'svelte/store'
import { it } from 'vitest'

import { routeSpans } from '../src/index.js'

/** A path store, and a RUM core that keeps the calls, as a harness. */
class PathHarness extends ComponentHarness {
  static create(): PathHarness {
    const harness = new PathHarness({ driver: 'none' })
    routeSpans(
      {
        route: (to, from) => {
          harness.calls.push(`route ${from ?? '-'} -> ${to}`)
          return () => void harness.calls.push(`end ${to}`)
        },
      },
      harness.path,
    )
    return harness
  }

  calls: string[] = []
  path = writable('/')

  async go(to: string): Promise<string[]> {
    this.path.set(to)
    await new Promise(resolve => setTimeout(resolve, 0))
    return [...this.calls]
  }
}
Harness({ host: testId('svelte-path') as Selector })(
  PathHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

it('routeSpans makes a route span for each path', async () => {
  await PathHarness.create()
    .go('/cart')
    .should.eql(['route - -> /', 'end /', 'route / -> /cart', 'end /cart'])
})
