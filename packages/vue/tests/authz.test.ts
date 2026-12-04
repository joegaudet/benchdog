import { AuthzClient } from '@benchdog-ts/authz'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { describe, expect, it } from 'vitest'

import { Can, createAuthzPlugin, useCan } from '../src/authz.js'

describe('Vue authz', () => {
  it('shows the controls that the decisions of the server allow, and updates', async () => {
    const client = new AuthzClient({
      principal: { id: 'val', kind: 'user', roles: ['viewer'] },
      decisions: { 'read:invoice': true, 'void:invoice:i1': true },
    })
    const Page = defineComponent({
      setup() {
        const canVoid = useCan('void', 'invoice', 'i1')
        return () =>
          h('p', [
            canVoid.value ? 'void ' : '',
            h(
              Can,
              { action: 'read', kind: 'invoice' },
              { default: () => 'read', fallback: () => 'no read' },
            ),
          ])
      },
    })
    const div = document.createElement('div')
    const app = createApp(Page).use(createAuthzPlugin(client))
    app.mount(div)
    expect(div.textContent).toBe('void read')
    client.set({ principal: null, decisions: {} })
    await nextTick()
    expect(div.textContent).toBe('no read')
    app.unmount()
  })
})
