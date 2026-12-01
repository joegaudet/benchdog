import { createClient, defineFlags } from '@benchdog-ts/client'
import { get } from 'svelte/store'
import { describe, expect, it } from 'vitest'

import { enabled, flagValue } from '../src/index.js'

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

describe('Svelte stores', () => {
  it('give the value, and tell subscribers about a change', () => {
    const client = createClient({ flags, payload })
    const on = enabled(client, 'new-checkout')
    const theme = flagValue(client, 'theme', 'classic')
    expect(get(on)).toBe(false)
    expect(get(theme)).toBe('ocean')

    const seen: boolean[] = []
    const stop = on.subscribe(v => seen.push(v))
    client.override('new-checkout', true)
    stop()
    client.override('new-checkout', false)
    expect(seen).toEqual([false, true])
  })
})
