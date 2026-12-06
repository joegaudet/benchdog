import type { Policy } from '@benchdog-ts/authz'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * The code policy of the authz admin contract. The host mounts the admin API with the users of
 * `@benchdog-ts/api-tests/fixture` and `authz: authzAdmin({ store: <new empty store>, policy:
 * AUTHZ_ADMIN_POLICY, protected })`, with the default permission hook:
 *
 * - read: a role in one environment or more (all four users);
 * - write (roles and grants): `admin` in one environment or more (`alice`);
 * - approve: `approver` or `admin` in one environment or more (`alice`, `amy`), not the person
 *   who asked.
 */
export const AUTHZ_ADMIN_POLICY: Policy = {
  roles: {
    viewer: { permissions: ['invoice.read'] },
    accountant: { permissions: ['invoice.*'] },
  },
  rules: [
    {
      name: 'freeze',
      effect: 'deny',
      permissions: ['invoice.approve'],
      when: { eq: [{ ref: 'context.freeze' }, true] },
    },
  ],
}

export interface AdminHost {
  baseUrl: string
  close(): Promise<void>
  /** A fetch for a host with no server (a fetch handler). Default: the global fetch. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>
}

/** The authz admin routes (A6): roles, grants, effective permissions, explain, audit, approvals. */
export function authzAdminContract(
  name: string,
  makeHost: (options: { protected: boolean }) => Promise<AdminHost>,
): void {
  const client =
    (host: () => AdminHost) =>
    async (method: string, path: string, user?: string, body?: unknown) => {
      const response = await (host().fetch ?? fetch)(`${host().baseUrl}${path}`, {
        method,
        headers: {
          ...(user ? { authorization: `Bearer ${user}` } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      return {
        status: response.status,
        body: (text ? JSON.parse(text) : null) as Record<string, unknown>,
      }
    }

  describe(`${name}: authz admin contract`, () => {
    let host: AdminHost
    beforeAll(async () => {
      host = await makeHost({ protected: false })
    })
    afterAll(() => host.close())
    const call = client(() => host)
    const reason = 'contract test'

    it('needs a signed-in user, and a role to read', async () => {
      expect((await call('GET', '/authz/roles')).status).toBe(401)
      const read = await call('GET', '/authz/roles', 'val')
      expect(read.status).toBe(200)
      expect(read.body).toMatchObject({ code: AUTHZ_ADMIN_POLICY.roles })
    })

    it('needs the write permission for a change', async () => {
      const put = await call('PUT', '/authz/roles/auditor', 'val', {
        permissions: ['invoice.read'],
        reason,
      })
      expect(put.status).toBe(403)
    })

    it('adds, changes and deletes a store role; a store role takes the place of a code role', async () => {
      expect(
        (
          await call('PUT', '/authz/roles/auditor', 'alice', {
            permissions: ['invoice.read'],
            reason,
          })
        ).status,
      ).toBe(200)
      expect(
        (
          await call('PUT', '/authz/roles/viewer', 'alice', {
            permissions: ['invoice.*'],
            description: 'More',
            reason,
          })
        ).status,
      ).toBe(200)
      const roles = (await call('GET', '/authz/roles', 'val')).body
      expect(roles.store).toEqual({
        auditor: { permissions: ['invoice.read'] },
        viewer: { permissions: ['invoice.*'], description: 'More' },
      })
      expect(roles).toMatchObject({
        roles: {
          viewer: { permissions: ['invoice.*'], description: 'More' },
          accountant: { permissions: ['invoice.*'] },
        },
      })
      expect((await call('DELETE', '/authz/roles/viewer', 'alice', { reason })).status).toBe(204)
      expect((await call('DELETE', '/authz/roles/viewer', 'alice', { reason })).status).toBe(404)
      expect((await call('GET', '/authz/roles', 'val')).body).toMatchObject({
        roles: { viewer: { permissions: ['invoice.read'] } },
      })
    })

    it('refuses a role with a bad pattern, and a change with no reason', async () => {
      expect(
        (await call('PUT', '/authz/roles/x', 'alice', { permissions: ['invoice.re*'], reason }))
          .status,
      ).toBe(422)
      expect(
        (await call('PUT', '/authz/roles/x', 'alice', { permissions: ['invoice.read'] })).status,
      ).toBe(422)
    })

    it('grants and revokes, and lists the grants of a subject', async () => {
      const grant = { subject: 'u1', role: 'accountant', tenant: 't1' }
      expect((await call('POST', '/authz/grants', 'alice', { grant, reason })).status).toBe(201)
      expect(
        (
          await call('POST', '/authz/grants', 'alice', {
            grant: { subject: 'u1', role: 'viewer' },
            reason,
          })
        ).status,
      ).toBe(201)
      const list = await call('GET', '/authz/grants?subject=u1', 'val')
      expect(list.body.grants).toHaveLength(2)
      expect(
        (
          await call('POST', '/authz/grants/revoke', 'alice', {
            grant: { subject: 'u1', role: 'viewer' },
            reason,
          })
        ).status,
      ).toBe(200)
      expect(
        (
          await call('POST', '/authz/grants/revoke', 'alice', {
            grant: { subject: 'u1', role: 'viewer' },
            reason,
          })
        ).status,
      ).toBe(404)
      expect(
        (await call('POST', '/authz/grants', 'alice', { grant: { subject: 'u1' }, reason })).status,
      ).toBe(422)
    })

    it('gives the effective roles and permissions of a subject for a target', async () => {
      const inT1 = await call('GET', '/authz/subjects/u1/effective?tenant=t1', 'val')
      expect(inT1.body).toEqual({
        subject: 'u1',
        tenant: 't1',
        roles: ['accountant'],
        permissions: ['invoice.*'],
      })
      const elsewhere = await call('GET', '/authz/subjects/u1/effective?tenant=t2', 'val')
      expect(elsewhere.body.roles).toEqual([])
    })

    it('explains a check', async () => {
      const resource = { kind: 'invoice', id: 'i1', tenant: 't1', attributes: {} }
      const allowed = await call('POST', '/authz/explain', 'val', {
        subject: 'u1',
        action: 'approve',
        resource,
        context: {},
      })
      expect(allowed.body).toMatchObject({
        allow: true,
        reason: 'ALLOW',
        policy: 'role:accountant',
      })
      expect(allowed.body.trace).toEqual(
        expect.arrayContaining([{ step: 'role', name: 'accountant', matched: true }]),
      )
      const frozen = await call('POST', '/authz/explain', 'val', {
        subject: 'u1',
        action: 'approve',
        resource,
        context: { freeze: true },
      })
      expect(frozen.body).toMatchObject({ allow: false, reason: 'DENY', policy: 'rule:freeze' })
    })

    it('keeps an audit chain of the changes', async () => {
      const audit = await call('GET', '/authz/audit', 'val')
      expect(audit.body.chain).toEqual({ valid: true })
      const entries = audit.body.entries as { action: string; actor: { id: string } }[]
      expect(entries.map(e => e.action)).toEqual([
        'authz.role.create',
        'authz.role.create',
        'authz.role.delete',
        'authz.grant.create',
        'authz.grant.create',
        'authz.grant.delete',
      ])
      expect(entries[0]!.actor.id).toBe('alice')
    })
  })

  describe(`${name}: authz admin contract, protected`, () => {
    let host: AdminHost
    beforeAll(async () => {
      host = await makeHost({ protected: true })
    })
    afterAll(() => host.close())
    const call = client(() => host)
    const reason = 'needs four eyes'

    it('keeps a change as an approval request (202), and applies it after a second person approves', async () => {
      const asked = await call('POST', '/authz/grants', 'alice', {
        grant: { subject: 'u9', role: 'accountant' },
        reason,
      })
      expect(asked.status).toBe(202)
      expect(asked.body).toMatchObject({
        state: 'pending',
        requestedBy: 'alice',
        change: { kind: 'grant' },
      })
      expect((await call('GET', '/authz/grants?subject=u9', 'val')).body.grants).toEqual([])
      expect(
        (await call('GET', '/authz/approvals?state=pending', 'val')).body.approvals,
      ).toHaveLength(1)
      expect(
        (
          await call('POST', `/authz/approvals/${String(asked.body.id)}/approve`, 'alice', {
            reason: 'mine',
          })
        ).status,
      ).toBe(403)
      expect(
        (
          await call('POST', `/authz/approvals/${String(asked.body.id)}/approve`, 'val', {
            reason: 'ok',
          })
        ).status,
      ).toBe(403)
      const done = await call('POST', `/authz/approvals/${String(asked.body.id)}/approve`, 'amy', {
        reason: 'ok',
      })
      expect(done.body).toMatchObject({ state: 'applied', decidedBy: 'amy' })
      expect((await call('GET', '/authz/grants?subject=u9', 'val')).body.grants).toHaveLength(1)
      expect(
        (
          await call('POST', `/authz/approvals/${String(asked.body.id)}/approve`, 'amy', {
            reason: 'again',
          })
        ).status,
      ).toBe(409)
    })

    it('does not apply a rejected change', async () => {
      const asked = await call('PUT', '/authz/roles/ops', 'alice', { permissions: ['*'], reason })
      expect(asked.status).toBe(202)
      const rejected = await call(
        'POST',
        `/authz/approvals/${String(asked.body.id)}/reject`,
        'amy',
        {
          reason: 'too wide',
        },
      )
      expect(rejected.body).toMatchObject({ state: 'rejected' })
      expect((await call('GET', '/authz/roles', 'val')).body.store).toEqual({})
    })
  })
}
