import { AuthzClient } from '@benchdog-ts/authz'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'

import { AuthzProvider, Can, useCan } from '../src/authz.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Toolbar() {
  const canVoid = useCan('void', 'invoice', 'i1')
  return createElement(
    'p',
    null,
    canVoid ? 'void ' : '',
    createElement(Can, { action: 'read', kind: 'invoice', fallback: 'no read' }, 'read'),
  )
}

describe('React authz', () => {
  it('shows the controls that the decisions of the server allow, and updates', async () => {
    const client = new AuthzClient({
      principal: { id: 'val', kind: 'user', roles: ['viewer'] },
      decisions: { 'read:invoice': true, 'void:invoice:i1': true },
    })
    const div = document.createElement('div')
    const root = createRoot(div)
    await act(async () =>
      root.render(createElement(AuthzProvider, { client }, createElement(Toolbar))),
    )
    expect(div.textContent).toBe('void read')
    await act(async () => client.set({ principal: null, decisions: {} }))
    expect(div.textContent).toBe('no read')
    root.unmount()
  })

  it('needs a provider', () => {
    const div = document.createElement('div')
    const root = createRoot(div)
    expect(() => act(() => root.render(createElement(Toolbar)))).toThrow(/AuthzProvider/)
  })
})
