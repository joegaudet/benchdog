import { engineVectors } from '@benchdog-ts/authz-tests'
import { describe, expect, it } from 'vitest'

import { casbinEngine, defaultModelText, policyRows } from '../src/index.js'

engineVectors('casbinEngine', policy => casbinEngine(policy), { engine: 'casbin' })

describe('the default Casbin model', () => {
  it('has a priority effect and the Benchdog matcher', () => {
    expect(defaultModelText).toContain('e = priority(p.eft) || deny')
    expect(defaultModelText).toContain('keyMatch(r.perm, p.perm)')
  })

  it('writes deny rules, then roles, then the permission row, then allow rules', () => {
    const rows = policyRows({
      roles: { b: { permissions: ['x.read'] }, a: { permissions: ['x.*'] } },
      rules: [
        { name: 'z', effect: 'allow', permissions: ['x.read'], when: true },
        { name: 'y', effect: 'deny', permissions: ['x.read'], when: false },
      ],
    })
    expect(rows.map(r => r.slice(1, 4))).toEqual([
      ['rule:y', 'x.read', 'deny'],
      ['role:a', 'x.*', 'allow'],
      ['role:b', 'x.read', 'allow'],
      ['permission', '*', 'allow'],
      ['rule:z', 'x.read', 'allow'],
    ])
  })
})
