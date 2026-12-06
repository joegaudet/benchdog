import { UnsupportedPlanError } from '@benchdog-ts/authz'
import { describe, expect, it } from 'vitest'

import { conditionFromCompile, regoModule } from '../src/index.js'
import type { CompileResult, Term } from '../src/index.js'

// Terms in the shape of the OPA Compile API (`/v1/compile`).
const v = (value: string): Term => ({ type: 'var', value })
const s = (value: string): Term => ({ type: 'string', value })
const n = (value: number): Term => ({ type: 'number', value })
const ref = (...parts: string[]): Term => ({
  type: 'ref',
  value: [v(parts[0]!), ...parts.slice(1).map(s)],
})
const op = (name: string): Term => ({
  type: 'ref',
  value: name.split('.').map((p, i) => (i === 0 ? v(p) : s(p))),
})
const get = (key: string, root = 'attributes'): Term => ({
  type: 'call',
  value: [
    op('object.get'),
    root === 'attributes' ? ref('input', 'resource', 'attributes') : ref('input', 'resource'),
    s(key),
    { type: 'null', value: {} },
  ],
})

describe('regoModule', () => {
  const module = regoModule(
    {
      roles: { viewer: { permissions: ['invoice.read'] } },
      rules: [
        {
          name: 'big',
          effect: 'deny',
          permissions: ['invoice.approve'],
          when: { gt: [{ ref: 'resource.attributes.amount' }, 10000] },
        },
      ],
    },
    'benchdog.authz',
  )

  it('declares the package and the Rego v1 syntax', () => {
    expect(module).toMatch(/^package benchdog\.authz$/m)
    expect(module).toContain('import rego.v1')
  })

  it('reads a missing value as null (SPEC 11.3)', () => {
    expect(module).toContain('object.get(input.resource.attributes, "amount", null)')
  })

  it('compares only numbers', () => {
    expect(module).toContain('bd_gt(a, b) if {')
    expect(module).toContain('is_number(a)')
  })

  it('rejects a reference that SPEC 11.3 does not define', () => {
    expect(() =>
      regoModule(
        {
          roles: {},
          rules: [
            {
              name: 'x',
              effect: 'allow',
              permissions: ['*'],
              when: { eq: [{ ref: 'resource.kind' }, 'a'] },
            },
          ],
        },
        'benchdog.authz',
      ),
    ).toThrow(/resource\.kind/)
  })
})

describe('conditionFromCompile', () => {
  it('reads no query as false and an empty query as true', () => {
    expect(conditionFromCompile({ result: {} })).toBe(false)
    expect(conditionFromCompile({ result: { queries: [[]] } })).toBe(true)
  })

  it('reads object.get with a value as an equality', () => {
    const result: CompileResult = {
      result: { queries: [[{ index: 0, terms: [...(get('ownerId').value as Term[]), s('u1')] }]] },
    }
    expect(conditionFromCompile(result)).toEqual({
      eq: [{ ref: 'resource.attributes.ownerId' }, 'u1'],
    })
  })

  it('drops the is_number guard of a comparison', () => {
    const result: CompileResult = {
      result: {
        queries: [
          [
            { index: 0, terms: [op('is_number'), get('amount')] },
            { index: 1, terms: [op('gt'), get('amount'), n(10000)] },
          ],
        ],
      },
    }
    expect(conditionFromCompile(result)).toEqual({
      gt: [{ ref: 'resource.attributes.amount' }, 10000],
    })
  })

  it('reads two queries as or, and a negated support rule as not', () => {
    const result: CompileResult = {
      result: {
        queries: [
          [{ index: 0, terms: [op('eq'), get('tenant', 'resource'), s('t1')] }],
          [{ index: 0, negated: true, terms: ref('data', 'partial', '__not1__') }],
        ],
        support: [
          {
            package: { path: [v('data'), s('partial')] },
            rules: [
              {
                head: { name: '__not1__', value: { type: 'boolean', value: true } },
                body: [{ index: 0, terms: [op('neq'), get('visibility'), s('public')] }],
              },
            ],
          },
        ],
      },
    }
    expect(conditionFromCompile(result)).toEqual({
      or: [
        { eq: [{ ref: 'resource.tenant' }, 't1'] },
        { not: { ne: [{ ref: 'resource.attributes.visibility' }, 'public'] } },
      ],
    })
  })

  it('follows a variable that object.get binds', () => {
    const result: CompileResult = {
      result: {
        queries: [
          [
            { index: 0, terms: [...(get('team').value as Term[]), v('__local0__')] },
            {
              index: 1,
              terms: [
                op('internal.member_2'),
                v('__local0__'),
                { type: 'array', value: [s('a'), s('b')] },
              ],
            },
          ],
        ],
      },
    }
    expect(conditionFromCompile(result)).toEqual({
      in: [{ ref: 'resource.attributes.team' }, ['a', 'b']],
    })
  })

  it('throws UnsupportedPlanError for a built-in that the plan grammar does not have', () => {
    const result: CompileResult = {
      result: { queries: [[{ index: 0, terms: [op('startswith'), get('name'), s('a')] }]] },
    }
    expect(() => conditionFromCompile(result)).toThrow(UnsupportedPlanError)
  })
})
