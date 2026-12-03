import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { it } from 'vitest'

import { useRumRoute } from '../src/index.js'
import type { RumLike } from '../src/index.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A component with `useRumRoute`, and a RUM core that keeps the calls, as a harness. */
class RouteHarness extends ComponentHarness {
  static create(): RouteHarness {
    return new RouteHarness({ driver: 'none' })
  }

  calls: string[] = []
  rum: RumLike = {
    route: (to, from) => {
      this.calls.push(`route ${from ?? '-'} -> ${to}`)
      return () => void this.calls.push(`end ${to}`)
    },
  }
  root: Root = createRoot(document.createElement('div'))
  Page = ({ path }: { path: string }) => {
    useRumRoute(this.rum, path)
    return null
  }

  async show(path: string): Promise<void> {
    await act(async () => this.root.render(createElement(this.Page, { path })))
    await act(() => new Promise(resolve => setTimeout(resolve, 0)))
  }

  async recorded(): Promise<string[]> {
    return [...this.calls]
  }
}
Harness({ host: testId('react-route') as Selector })(
  RouteHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

it('useRumRoute makes a route span for each path', async () => {
  const page = RouteHarness.create()
  await page.show('/')
  await page.show('/cart')
  await page
    .recorded()
    .should.eql(['route - -> /', 'end /', 'end /', 'route / -> /cart', 'end /cart'])
})
