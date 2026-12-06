import { createElement, useCallback, useEffect, useState } from 'react'

import type { ElementsClient, Member } from './index.js'

export interface MemberListProps {
  client: ElementsClient
  tenant: string
  /** The reason that goes in the audit log for each change. */
  reason: string
}

/** The members of a tenant, each with a role picker. Embed it in your own admin area. */
export function MemberList({ client, tenant, reason }: MemberListProps) {
  const [members, setMembers] = useState<Member[]>([])
  const [roles, setRoles] = useState<string[]>([])
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const [m, r] = await Promise.all([client.members(tenant), client.roles()])
      setMembers(m)
      setRoles(r)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [client, tenant])
  useEffect(() => void load(), [load])

  const change = async (id: string, role: string) => {
    setError('')
    try {
      await client.setRole(id, tenant, role === '' ? null : role, reason)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return createElement(
    'div',
    { className: 'bd-members', 'data-testid': 'member-list' },
    error ? createElement('p', { role: 'alert' }, error) : null,
    createElement(
      'ul',
      null,
      members.map(m =>
        createElement(
          'li',
          { key: m.id, 'data-testid': 'member' },
          createElement('span', null, m.name ? `${m.name} (${m.id})` : m.id),
          createElement(RolePicker, {
            id: m.id,
            roles,
            value: m.roles[0] ?? '',
            onChange: (role: string) => void change(m.id, role),
          }),
        ),
      ),
    ),
  )
}

export interface RolePickerProps {
  /** The member id, for the label and the test id. */
  id: string
  roles: string[]
  value: string
  onChange(role: string): void
}

/** A select of the roles. The empty option removes the member from the tenant. */
export function RolePicker({ id, roles, value, onChange }: RolePickerProps) {
  return createElement(
    'select',
    {
      'aria-label': `Role of ${id}`,
      'data-testid': `role-picker-${id}`,
      value,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    },
    createElement('option', { value: '' }, 'No role'),
    ...roles.map(r => createElement('option', { key: r, value: r }, r)),
  )
}
