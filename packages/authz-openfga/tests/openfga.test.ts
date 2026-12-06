import { describe, expect, it } from 'vitest'

import { objectId, openFgaModel, patternChain, readsResource, refCel } from '../src/index.js'

describe('objectId', () => {
  it('escapes the characters that OpenFGA ids cannot hold', () => {
    expect(objectId('invoice.*')).toBe('invoice.%2A')
    expect(objectId('*')).toBe('%2A')
    expect(objectId('a:b#c d%')).toBe('a%3Ab%23c%20d%25')
  })
})

describe('patternChain', () => {
  it('links a permission to each pattern that matches it (SPEC 11.1)', () => {
    expect(patternChain('invoice.read')).toEqual([
      { user: 'permission:invoice.%2A', relation: 'parent', object: 'permission:invoice.read' },
      { user: 'permission:%2A', relation: 'parent', object: 'permission:invoice.%2A' },
    ])
    expect(patternChain('a.b.c').map(t => t.object)).toEqual([
      'permission:a.b.c',
      'permission:a.b.%2A',
      'permission:a.%2A',
    ])
  })
})

describe('refCel', () => {
  it('reads a missing value as null, with any key', () => {
    expect(refCel('resource.attributes.a-b')).toBe(
      'dyn("a-b" in resource.attributes ? resource.attributes["a-b"] : null)',
    )
    expect(refCel('context.hour')).toBe('dyn("hour" in context ? context["hour"] : null)')
  })
})

describe('readsResource', () => {
  it('is true when a condition reads the resource', () => {
    expect(readsResource({ not: { eq: [{ ref: 'resource.id' }, 'x'] } })).toBe(true)
    expect(readsResource({ eq: [{ ref: 'context.freeze' }, true] })).toBe(false)
  })
})

describe('openFgaModel', () => {
  const { model, tuples } = openFgaModel({
    roles: { viewer: { permissions: ['invoice.read'] } },
    rules: [
      {
        name: 'freeze',
        effect: 'deny',
        permissions: ['invoice.*'],
        when: { eq: [{ ref: 'context.freeze' }, true] },
      },
      {
        name: 'own',
        effect: 'allow',
        permissions: ['invoice.read'],
        when: { eq: [{ ref: 'resource.attributes.ownerId' }, { ref: 'principal.id' }] },
      },
    ],
  })

  it('has a CEL condition for each rule', () => {
    expect(Object.keys(model.conditions ?? {})).toEqual(['bd_rule_0', 'bd_rule_1'])
  })

  it('writes the roles and the rules as tuples', () => {
    expect(tuples).toContainEqual({
      user: 'role:viewer#assignee',
      relation: 'granted',
      object: 'permission:invoice.read',
    })
    expect(tuples).toContainEqual({
      user: 'user:*',
      relation: 'active',
      object: 'rule:0',
      condition: { name: 'bd_rule_0' },
    })
    expect(tuples).toContainEqual({
      user: 'rule:0#active',
      relation: 'denied',
      object: 'permission:invoice.%2A',
    })
  })

  it('puts a rule that reads the resource on the relations for the plan', () => {
    expect(tuples).toContainEqual({
      user: 'rule:1#active',
      relation: 'granted_r',
      object: 'permission:invoice.read',
    })
    expect(tuples).toContainEqual({
      user: 'rule:1#linked',
      relation: 'granted_r_any',
      object: 'permission:invoice.read',
    })
  })
})
