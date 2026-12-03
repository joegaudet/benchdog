import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { createConsent } from '@benchdog-ts/client'
import type { Consent } from '@benchdog-ts/client'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { it } from 'vitest'

import { useConsent } from '../src/index.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Banner({ consent }: { consent: Consent }) {
  const { state, hasChoice } = useConsent(consent)
  return createElement(
    'p',
    null,
    hasChoice ? `analytics ${String(state.choice?.analytics)}` : 'banner',
  )
}

/** A component with `useConsent`, rendered in a new root, as a harness. */
class ConsentHookHarness extends ComponentHarness {
  static async render(): Promise<ConsentHookHarness> {
    const harness = new ConsentHookHarness({ driver: 'none' })
    harness.consent = createConsent({
      storage: null,
      session: null,
      gtag: null,
      gpc: false,
      fetch: async () => new Response(null),
    })
    const root = createRoot(harness.container)
    await act(async () => root.render(createElement(Banner, { consent: harness.consent })))
    return harness
  }

  consent!: Consent
  container = document.createElement('div')

  async text(): Promise<string> {
    return this.container.textContent ?? ''
  }

  async choose(analytics: boolean): Promise<void> {
    await act(() => this.consent.choose({ analytics }))
  }
}
Harness({ host: testId('react-consent') as Selector })(
  ConsentHookHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

it('useConsent re-renders after a choice', async () => {
  const page = await ConsentHookHarness.render()
  await page.text().should.equal('banner')
  await page.choose(true)
  await page.text().should.equal('analytics true')
})
