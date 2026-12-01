import { describe, expect, it } from 'vitest'

/**
 * The fixture that a host MUST set up for the contract:
 *
 * - Environments, in this order: `development` (promotes to `production`) and `production`.
 * - Users, sent as `Authorization: Bearer <id>`. No header, or an unknown id, is not signed in.
 *   - `alice`: `admin` in both environments.
 *   - `eve`: `editor` in `development`, `viewer` in `production`.
 *   - `val`: `viewer` in both environments.
 * - The client actor (for `GET /client`) is the signed-in user: `{ id: "user:<id>" }`.
 * - The store is empty, and each `makeHost()` call gives a new host with a new store.
 */
export const CONTRACT_FIXTURE = {
  environments: [
    { name: 'development', protected: false, promotesTo: 'production' },
    { name: 'production', protected: false, promotesTo: null },
  ],
  roles: {
    alice: { development: 'admin', production: 'admin' },
    eve: { development: 'editor', production: 'viewer' },
    val: { development: 'viewer', production: 'viewer' },
  },
} as const

/** A running host. `baseUrl` is the API root, for example `http://127.0.0.1:4000/benchdog/api`. */
export interface Host {
  baseUrl: string
  close(): Promise<void>
}

type User = 'alice' | 'eve' | 'val' | null

export function adminApiContract(name: string, makeHost: () => Promise<Host>): void {
  const call = async (
    host: Host,
    user: User,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const response = await fetch(`${host.baseUrl}${path}`, {
      method,
      headers: {
        ...(user ? { authorization: `Bearer ${user}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const type = response.headers.get('content-type') ?? ''
    const json = type.includes('json') ? await response.json() : undefined
    return { status: response.status, json, headers: response.headers }
  }

  const withHost = (test: (host: Host) => Promise<void>) => async () => {
    const host = await makeHost()
    try {
      await test(host)
    } finally {
      await host.close()
    }
  }

  const put = (
    host: Host,
    user: User,
    env: string,
    flag: object,
    extra: Record<string, string> = {},
  ) =>
    call(
      host,
      user,
      'PUT',
      `/environments/${env}/flags/${(flag as { key: string }).key}`,
      { flag, reason: 'test' },
      extra,
    )

  describe(`${name}: admin API contract`, () => {
    describe('authentication and roles', () => {
      it(
        'refuses a request that is not signed in',
        withHost(async host => {
          const r = await call(host, null, 'GET', '/environments/development/flags')
          expect(r.status).toBe(401)
          expect(r.headers.get('content-type')).toContain('application/problem+json')
          expect(r.json.code).toBe('UNAUTHENTICATED')
        }),
      )

      it(
        'gives the user and a role for each environment',
        withHost(async host => {
          const r = await call(host, 'eve', 'GET', '/me')
          expect(r.status).toBe(200)
          expect(r.json).toEqual({
            user: { id: 'eve' },
            roles: { development: 'editor', production: 'viewer' },
          })
        }),
      )

      it(
        'lets a viewer read but not write',
        withHost(async host => {
          expect((await call(host, 'val', 'GET', '/environments/development/flags')).status).toBe(
            200,
          )
          const r = await put(host, 'val', 'development', { key: 'a' })
          expect(r.status).toBe(403)
          expect(r.json.code).toBe('FORBIDDEN')
        }),
      )

      it(
        'checks the role in the environment of the request',
        withHost(async host => {
          expect((await put(host, 'eve', 'development', { key: 'a' })).status).toBe(200)
          expect((await put(host, 'eve', 'production', { key: 'a' })).status).toBe(403)
        }),
      )
    })

    describe('meta', () => {
      it(
        'lists the environments in promotion order',
        withHost(async host => {
          const r = await call(host, 'val', 'GET', '/environments')
          expect(r.json).toEqual({ environments: CONTRACT_FIXTURE.environments })
        }),
      )

      it(
        'gives the capabilities',
        withHost(async host => {
          const r = await call(host, 'val', 'GET', '/capabilities')
          expect(r.status).toBe(200)
          expect(typeof r.json.backend).toBe('string')
          expect(r.json.capabilities).toEqual(expect.arrayContaining(['boolean', 'write']))
        }),
      )

      it(
        'gives 404 for an unknown environment',
        withHost(async host => {
          const r = await call(host, 'alice', 'GET', '/environments/qa/flags')
          expect(r.status).toBe(404)
          expect(r.json.code).toBe('NOT_FOUND')
        }),
      )
    })

    describe('flags', () => {
      it(
        'creates, reads, replaces and deletes a flag',
        withHost(async host => {
          const created = await put(host, 'alice', 'development', {
            key: 'new-checkout',
            gates: { actors: ['user:1'] },
          })
          expect(created.status).toBe(200)
          expect(created.json).toEqual({ key: 'new-checkout', gates: { actors: ['user:1'] } })
          expect(created.headers.get('etag')).toBeTruthy()

          const read = await call(
            host,
            'val',
            'GET',
            '/environments/development/flags/new-checkout',
          )
          expect(read.json).toEqual(created.json)

          await put(host, 'alice', 'development', { key: 'new-checkout', gates: { boolean: true } })
          const set = await call(host, 'val', 'GET', '/environments/development/flags')
          expect(set.json.flags).toEqual({
            'new-checkout': { key: 'new-checkout', gates: { boolean: true } },
          })

          const deleted = await call(
            host,
            'alice',
            'DELETE',
            '/environments/development/flags/new-checkout?reason=done',
          )
          expect(deleted.status).toBe(204)
          expect(
            (await call(host, 'val', 'GET', '/environments/development/flags/new-checkout')).status,
          ).toBe(404)
        }),
      )

      it(
        'requires a reason for each write',
        withHost(async host => {
          const r = await call(host, 'alice', 'PUT', '/environments/development/flags/a', {
            flag: { key: 'a' },
          })
          expect(r.status).toBe(422)
          expect(r.json.code).toBe('INVALID')
          expect(
            (await call(host, 'alice', 'DELETE', '/environments/development/flags/a')).status,
          ).toBe(422)
        }),
      )

      it(
        'refuses a flag that the JSON Schema refuses',
        withHost(async host => {
          const r = await put(host, 'alice', 'development', {
            key: 'a',
            gates: { expression: { Eval: [1] } },
          })
          expect(r.status).toBe(422)
          expect(r.json.code).toBe('INVALID')
        }),
      )

      it(
        'refuses a flag that names a variation it does not have',
        withHost(async host => {
          const r = await put(host, 'alice', 'development', {
            key: 'a',
            fallthrough: { variation: 'maybe' },
          })
          expect(r.status).toBe(422)
        }),
      )

      it(
        'refuses a body key that is not the path key',
        withHost(async host => {
          const r = await call(host, 'alice', 'PUT', '/environments/development/flags/a', {
            flag: { key: 'b' },
            reason: 'x',
          })
          expect(r.status).toBe(422)
        }),
      )

      it(
        'refuses a write with an old ETag',
        withHost(async host => {
          const first = await put(host, 'alice', 'development', { key: 'a' })
          const etag = first.headers.get('etag')!
          await put(host, 'eve', 'development', { key: 'a', gates: { boolean: true } })
          const stale = await put(host, 'alice', 'development', { key: 'a' }, { 'if-match': etag })
          expect(stale.status).toBe(412)
          expect(stale.json.code).toBe('PRECONDITION_FAILED')
          const current = (
            await call(host, 'val', 'GET', '/environments/development/flags')
          ).headers.get('etag')!
          expect(
            (await put(host, 'alice', 'development', { key: 'a' }, { 'if-match': current })).status,
          ).toBe(200)
        }),
      )

      it(
        'gives 404 when it deletes a flag that does not exist',
        withHost(async host => {
          const r = await call(
            host,
            'alice',
            'DELETE',
            '/environments/development/flags/nope?reason=x',
          )
          expect(r.status).toBe(404)
        }),
      )
    })

    describe('kill switch and promotion', () => {
      it(
        'kills a flag in one environment',
        withHost(async host => {
          await put(host, 'alice', 'development', { key: 'a', gates: { boolean: true } })
          const r = await call(host, 'eve', 'POST', '/environments/development/flags/a/kill', {
            reason: 'incident',
          })
          expect(r.status).toBe(200)
          expect(r.json.enabled).toBe(false)
          const log = await call(host, 'val', 'GET', '/environments/development/audit')
          expect(log.json.entries[0].action).toBe('flag.kill')
        }),
      )

      it(
        'kills a flag in all environments',
        withHost(async host => {
          await put(host, 'alice', 'development', { key: 'a', gates: { boolean: true } })
          await put(host, 'alice', 'production', { key: 'a', gates: { boolean: true } })
          const r = await call(host, 'alice', 'POST', '/environments/development/flags/a/kill', {
            reason: 'incident',
            allEnvironments: true,
          })
          expect(r.status).toBe(200)
          const prod = await call(host, 'val', 'GET', '/environments/production/flags/a')
          expect(prod.json.enabled).toBe(false)
        }),
      )

      it(
        'promotes a flag to the next environment',
        withHost(async host => {
          await put(host, 'alice', 'development', { key: 'a', gates: { percentageOfActors: 25 } })
          const r = await call(host, 'alice', 'POST', '/environments/development/flags/a/promote', {
            to: 'production',
            reason: 'ship',
          })
          expect(r.status).toBe(200)
          expect(r.json).toEqual({ key: 'a', gates: { percentageOfActors: 25 } })
          const log = await call(host, 'val', 'GET', '/environments/production/audit')
          expect(log.json.entries[0].action).toBe('flag.promote')
        }),
      )

      it(
        'needs a write role in the target environment to promote',
        withHost(async host => {
          await put(host, 'eve', 'development', { key: 'a' })
          const r = await call(host, 'eve', 'POST', '/environments/development/flags/a/promote', {
            to: 'production',
            reason: 'ship',
          })
          expect(r.status).toBe(403)
        }),
      )
    })

    describe('segments', () => {
      it(
        'saves a segment, and refuses to delete one that a flag uses',
        withHost(async host => {
          const expression = { Equal: [{ Property: 'plan' }, 'pro'] }
          const saved = await call(host, 'alice', 'PUT', '/environments/development/segments/pro', {
            expression,
            reason: 'x',
          })
          expect(saved.status).toBe(200)
          await put(host, 'alice', 'development', {
            key: 'a',
            gates: { expression: { Segment: 'pro' } },
          })
          const blocked = await call(
            host,
            'alice',
            'DELETE',
            '/environments/development/segments/pro?reason=x',
          )
          expect(blocked.status).toBe(409)
          expect(blocked.json.code).toBe('CONFLICT')
          await call(host, 'alice', 'DELETE', '/environments/development/flags/a?reason=x')
          expect(
            (await call(host, 'alice', 'DELETE', '/environments/development/segments/pro?reason=x'))
              .status,
          ).toBe(204)
        }),
      )
    })

    describe('audit', () => {
      it(
        'lists entries newest first, with filters and pages',
        withHost(async host => {
          for (const key of ['a', 'b', 'c']) await put(host, 'alice', 'development', { key })
          await put(host, 'eve', 'development', { key: 'a', gates: { boolean: true } })

          const all = await call(host, 'val', 'GET', '/environments/development/audit')
          expect(all.json.entries.map((e: { seq: number }) => e.seq)).toEqual([4, 3, 2, 1])
          expect(all.json.entries[0].actor.id).toBe('eve')
          expect(all.json.entries[0].reason).toBe('test')

          const byFlag = await call(host, 'val', 'GET', '/environments/development/audit?flag=a')
          expect(byFlag.json.entries.map((e: { seq: number }) => e.seq)).toEqual([4, 1])

          const byActor = await call(
            host,
            'val',
            'GET',
            '/environments/development/audit?actor=eve',
          )
          expect(byActor.json.entries.map((e: { seq: number }) => e.seq)).toEqual([4])

          const page = await call(host, 'val', 'GET', '/environments/development/audit?limit=3')
          expect(page.json.entries).toHaveLength(3)
          expect(page.json.next).toBe(2)
          const rest = await call(
            host,
            'val',
            'GET',
            '/environments/development/audit?limit=3&before=2',
          )
          expect(rest.json.entries.map((e: { seq: number }) => e.seq)).toEqual([1])
          expect(rest.json.next).toBeNull()
        }),
      )

      it(
        'verifies the chain',
        withHost(async host => {
          await put(host, 'alice', 'development', { key: 'a' })
          await put(host, 'alice', 'development', { key: 'b' })
          const r = await call(host, 'val', 'GET', '/environments/development/audit/verify')
          expect(r.json).toEqual({ valid: true })
        }),
      )
    })

    describe('client payload', () => {
      it(
        'evaluates the client flags for the signed-in user',
        withHost(async host => {
          await put(host, 'alice', 'production', {
            key: 'shown',
            gates: { actors: ['user:eve'] },
            tags: ['client'],
          })
          await put(host, 'alice', 'production', { key: 'hidden', gates: { boolean: true } })
          const r = await call(host, 'eve', 'GET', '/client?env=production')
          expect(r.status).toBe(200)
          expect(r.json.flags).toEqual({ shown: { value: true, variation: 'on' } })
          expect(r.json.environment).toBe('production')
        }),
      )
    })

    describe('stream', () => {
      it(
        'sends a change event after a write',
        withHost(async host => {
          const controller = new AbortController()
          const response = await fetch(`${host.baseUrl}/stream?env=development`, {
            headers: { authorization: 'Bearer val' },
            signal: controller.signal,
          })
          expect(response.headers.get('content-type')).toContain('text/event-stream')
          const reader = response.body!.getReader()
          const decoder = new TextDecoder()
          let text = ''
          const read = (async () => {
            while (!text.includes('event: change')) {
              const { value, done } = await reader.read()
              if (done) break
              text += decoder.decode(value)
            }
          })()
          await put(host, 'alice', 'development', { key: 'a' })
          await read
          controller.abort()
          expect(text).toContain('event: change')
          expect(text).toContain('"environment":"development"')
        }),
      )
    })
  })
}
