import { createClient, defineFlags } from '@benchdog-ts/client'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, expectTypeOf, it } from 'vitest'

import { BenchdogProvider, useEnabled, useFlagValue } from '../src/index.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const flags = defineFlags({
  'new-checkout': { type: 'boolean' },
  theme: { type: 'string', variations: ['classic', 'ocean'] },
})
const payload = {
  generatedAt: '2026-12-01T00:00:00Z',
  flags: {
    'new-checkout': { value: false, variation: 'off' },
    theme: { value: 'ocean', variation: 'ocean' },
  },
}

function Page() {
  const on = useEnabled<typeof flags>('new-checkout')
  const theme = useFlagValue<typeof flags, 'theme'>('theme', 'classic')
  expectTypeOf(theme).toEqualTypeOf<'classic' | 'ocean'>()
  return createElement('p', null, `${on ? 'new' : 'old'} ${theme}`)
}

describe('React', () => {
  it('reads values and re-renders after a change', async () => {
    const client = createClient({ flags, payload })
    const div = document.createElement('div')
    const root = createRoot(div)
    await act(async () =>
      root.render(createElement(BenchdogProvider<typeof flags>, { client }, createElement(Page))),
    )
    expect(div.textContent).toBe('old ocean')

    await act(async () => client.override('new-checkout', true))
    expect(div.textContent).toBe('new ocean')
    await act(async () => root.unmount())
  })

  it('throws a clear error without a provider', () => {
    const div = document.createElement('div')
    const root = createRoot(div)
    expect(() => act(() => root.render(createElement(Page)))).toThrow(/BenchdogProvider/)
  })
})
