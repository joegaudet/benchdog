import { describe, expect, it } from 'vitest'

import { celCondition } from '../src/index.js'

const ref = (path: string) => `R(${path})`

describe('celCondition', () => {
  it('writes and, or and not', () => {
    expect(
      celCondition(
        {
          and: [
            { eq: [{ ref: 'resource.attributes.b' }, 1] },
            { not: { ne: [{ ref: 'context.d' }, 'x'] } },
          ],
        },
        ref,
      ),
    ).toBe('((R(resource.attributes.b) == 1) && !(R(context.d) != "x"))')
  })

  it('guards a comparison with a number type test', () => {
    expect(celCondition({ lt: [{ ref: 'resource.attributes.b' }, 3] }, ref)).toBe(
      '((type(R(resource.attributes.b)) == int || type(R(resource.attributes.b)) == uint || type(R(resource.attributes.b)) == double) && R(resource.attributes.b) < 3)',
    )
  })

  it('guards `in` with a list type test when the list is a reference', () => {
    expect(celCondition({ in: ['x', { ref: 'resource.attributes.b' }] }, ref)).toBe(
      '(type(R(resource.attributes.b)) == list && "x" in R(resource.attributes.b))',
    )
    expect(celCondition({ in: [{ ref: 'resource.attributes.b' }, ['x', 1]] }, ref)).toBe(
      '(R(resource.attributes.b) in ["x", 1])',
    )
  })

  it('writes a known result as a literal', () => {
    expect(celCondition({ eq: ['10', 10] }, ref)).toBe('false')
    expect(celCondition({ gt: [{ ref: 'resource.attributes.b' }, 'z'] }, ref)).toBe('false')
    expect(celCondition({ in: [{ ref: 'resource.attributes.b' }, 'abc'] }, ref)).toBe('false')
  })
})
