import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'

import type { Policy } from '@benchdog-ts/authz'
import { engineVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import { cerbosEngine, cerbosPolicies } from '../../src/index.js'

const url = process.env.BENCHDOG_TEST_CERBOS_URL
if (!url) throw new Error('Set BENCHDOG_TEST_CERBOS_URL (see scripts/authz-services.sh).')

// The Cerbos server reads this directory (scripts/authz-services.sh mounts it).
const dir = new URL('../../policies/', import.meta.url)

/** Writes the policy for a new resource kind, and waits until Cerbos loads it. */
async function deploy(policy: Policy) {
  const resourceKind = `benchdog_t${randomUUID().replaceAll('-', '')}`
  mkdirSync(dir, { recursive: true })
  for (const doc of cerbosPolicies(policy, { resourceKind }))
    writeFileSync(new URL(`${doc.resourcePolicy.resource}.json`, dir), JSON.stringify(doc, null, 2))
  const engine = cerbosEngine({ url: url!, resourceKind })
  const probe = { id: 'probe', kind: 'user' as const, roles: [], attributes: {} }
  for (let i = 0; i < 100; i++) {
    if (await engine.loaded(probe)) return engine
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  throw new Error(`Cerbos did not load the policy ${resourceKind}.`)
}

engineVectors('cerbosEngine', policy => deploy(policy), { engine: 'cerbos' })

describe('cerbosEngine against the server', () => {
  it('says that a resource kind with no policy is not loaded', async () => {
    const engine = cerbosEngine({ url: url!, resourceKind: 'benchdog_none' })
    expect(await engine.loaded({ id: 'u', kind: 'user', roles: [], attributes: {} })).toBe(false)
  })

  it('plans a negated comparison on a string as true', async () => {
    const engine = await deploy({
      roles: {},
      rules: [
        {
          name: 'small',
          effect: 'allow',
          permissions: ['team.read'],
          when: { not: { lt: [{ ref: 'resource.attributes.size' }, 2] } },
        },
      ],
    })
    const p = { id: 'u1', kind: 'user' as const, roles: [], attributes: {} }
    const strings = await engine.check(p, 'read', {
      kind: 'team',
      id: 'a',
      attributes: { size: '1' },
    })
    expect(strings.allow).toBe(true)
    const small = await engine.check(p, 'read', { kind: 'team', id: 'b', attributes: { size: 1 } })
    expect(small.allow).toBe(false)
  })
})
