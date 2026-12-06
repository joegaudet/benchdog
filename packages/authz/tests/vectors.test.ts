import { authzVectors, engineVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import { effectiveRoles, memoryEngine } from '../src/index.js'
import type { Grant } from '../src/index.js'

engineVectors('memoryEngine', policy => memoryEngine(policy), { engine: 'memory' })

interface MergeCase {
  name: string
  principal: { id: string; tenant?: string }
  claimRoles: string[]
  grants: Grant[]
  target: { tenant?: string; resource?: { kind: string; id: string } }
  roles: string[]
}

describe('spec/vectors/authz/merge.json', () => {
  for (const c of authzVectors<{ cases: MergeCase[] }>('merge').cases) {
    it(c.name, () => {
      expect(effectiveRoles(c.principal, c.claimRoles, c.grants, c.target)).toEqual(c.roles)
    })
  }
})
