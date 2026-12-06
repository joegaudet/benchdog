import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'

import { ElementsClient } from '../src/index.js'
import { MemberList } from '../src/react.js'
import { backend } from './backend.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 20)))

describe('<MemberList> (React)', () => {
  it('lists the members, and changes a role with the role picker', async () => {
    const { fetch, base } = await backend()
    const client = new ElementsClient({ base, fetch })
    const div = document.createElement('div')
    const root = createRoot(div)
    await act(async () =>
      root.render(createElement(MemberList, { client, tenant: 'acme', reason: 'Admin area' })),
    )
    await settle()
    const rows = () => [...div.querySelectorAll('[data-testid="member"]')].map(r => r.textContent)
    expect(rows()).toEqual([
      expect.stringContaining('Ana (u1)'),
      expect.stringContaining('Bo (u2)'),
    ])
    const picker = div.querySelector<HTMLSelectElement>('[data-testid="role-picker-u1"]')!
    expect(picker.value).toBe('viewer')
    expect([...picker.options].map(o => o.value)).toEqual(['', 'accountant', 'viewer'])
    await act(async () => {
      picker.value = 'accountant'
      picker.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()
    expect((await client.members('acme')).find(m => m.id === 'u1')!.roles).toEqual(['accountant'])
    expect(div.querySelector<HTMLSelectElement>('[data-testid="role-picker-u1"]')!.value).toBe(
      'accountant',
    )
    root.unmount()
  })
})
