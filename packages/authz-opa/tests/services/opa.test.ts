import { randomUUID } from 'node:crypto'

import { evaluatePlan } from '@benchdog-ts/authz'
import { engineVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import { opaEngine } from '../../src/index.js'

const url = process.env.BENCHDOG_TEST_OPA_URL
if (!url) throw new Error('Set BENCHDOG_TEST_OPA_URL (see scripts/authz-services.sh).')

// Each engine gets its own package, so the runs do not share rules.
const packageName = () => `benchdog.authz.t${randomUUID().replaceAll('-', '')}`

engineVectors('opaEngine', policy => opaEngine(policy, { url, packageName: packageName() }), {
  engine: 'opa',
})

describe('opaEngine against the server', () => {
  it('gives ERROR through the core when the server does not answer', async () => {
    const engine = opaEngine(
      { roles: {}, rules: [] },
      { url: 'http://127.0.0.1:9', packageName: packageName() },
    )
    await expect(
      engine.check({ id: 'u', kind: 'user', roles: [], attributes: {} }, 'read', {
        kind: 'x',
        attributes: {},
      }),
    ).rejects.toThrow()
  })

  it('does not upload the module when upload is false', async () => {
    const name = packageName()
    const engine = opaEngine({ roles: {}, rules: [] }, { url, packageName: name, upload: false })
    await expect(
      engine.check({ id: 'u', kind: 'user', roles: [], attributes: {} }, 'read', {
        kind: 'x',
        attributes: {},
      }),
    ).rejects.toThrow(/no decision/)
  })

  it('plans `in` with a list on the resource, and a negated comparison', async () => {
    const engine = opaEngine(
      {
        roles: {},
        rules: [
          {
            name: 'members',
            effect: 'allow',
            permissions: ['team.read'],
            when: { in: [{ ref: 'principal.id' }, { ref: 'resource.attributes.members' }] },
          },
          {
            name: 'small',
            effect: 'deny',
            permissions: ['team.read'],
            when: { not: { gte: [{ ref: 'resource.attributes.size' }, 2] } },
          },
        ],
      },
      { url, packageName: packageName() },
    )
    const plan = await engine.plan(
      { id: 'u1', kind: 'user', roles: [], attributes: {} },
      'read',
      'team',
      {},
    )
    const teams = [
      { id: 'a', members: ['u1'], size: 3 },
      { id: 'b', members: ['u2'], size: 3 },
      { id: 'c', members: ['u1'], size: 1 },
      { id: 'd', members: 'u1', size: 3 },
      { id: 'e', members: ['u1'], size: '3' },
    ]
    const matches = teams
      .filter(({ id, ...attributes }) => evaluatePlan(plan, { kind: 'team', id, attributes }))
      .map(t => t.id)
    expect(matches).toEqual(['a'])
  })
})
