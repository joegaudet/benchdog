import { createClient, defineFlags } from '@benchdog-ts/client'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { describe, expect, it } from 'vitest'

import { createBenchdogPlugin, useEnabled, useFlagValue } from '../src/index.js'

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

describe('Vue', () => {
  it('reads values and updates after a change', async () => {
    const client = createClient({ flags, payload })
    const Page = defineComponent({
      setup() {
        const on = useEnabled<typeof flags>('new-checkout')
        const theme = useFlagValue<typeof flags, 'theme'>('theme', 'classic')
        return () => h('p', `${on.value ? 'new' : 'old'} ${theme.value}`)
      },
    })
    const div = document.createElement('div')
    const app = createApp(Page).use(createBenchdogPlugin(client))
    app.mount(div)
    expect(div.textContent).toBe('old ocean')
    client.override('new-checkout', true)
    await nextTick()
    expect(div.textContent).toBe('new ocean')
    app.unmount()
  })
})
