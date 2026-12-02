import { module, test } from 'qunit'
import type { Expression, FlagSet } from '@benchdog-ts/core'

import {
  Condition,
  Group,
  Percentage,
  Raw,
  SegmentRef,
  TimeCondition,
  actorListExpression,
  actorListOf,
  checkExpression,
  describe,
  fromExpression,
  isBlank,
  problems,
  segmentUsers,
  toExpression,
} from 'benchdog-dashboard/expression-model'

// Each eval vector file. The test reads every expression in it.
const VECTORS = import.meta.glob<{ flagSet?: FlagSet }>('../../../../spec/vectors/eval/*.json', {
  eager: true,
  import: 'default',
})

/** Each expression in a flag set, with a name that says where it is. */
function expressionsIn(file: string, set: FlagSet): [string, Expression][] {
  const found: [string, Expression][] = []
  for (const flag of Object.values(set.flags ?? {})) {
    if (flag.gates?.expression !== undefined)
      found.push([`${file} ${flag.key} gate`, flag.gates.expression])
    for (const rule of flag.rules ?? [])
      found.push([`${file} ${flag.key} rule ${rule.id}`, rule.expression])
    for (const [i, step] of (flag.schedule ?? []).entries())
      if (step.set.gates?.expression !== undefined)
        found.push([`${file} ${flag.key} schedule ${i}`, step.set.gates.expression])
  }
  for (const [name, expression] of Object.entries(set.segments ?? {}))
    found.push([`${file} segment ${name}`, expression])
  return found
}

const ALL = Object.entries(VECTORS).flatMap(([path, v]) =>
  v.flagSet ? expressionsIn(path.split('/').pop()!, v.flagSet) : [],
)

const roundTrip = (e: Expression) => toExpression(fromExpression(e))

module('Unit | expression model', function () {
  test('every expression in the eval vectors round-trips, or opens as JSON', function (assert) {
    assert.ok(ALL.length > 25, `it found the vector expressions (${ALL.length})`)
    for (const [where, e] of ALL) {
      assert.deepEqual(roundTrip(e), e, `${where} round-trips`)
      const node = fromExpression(e)
      if (node instanceof Raw) assert.deepEqual(JSON.parse(node.text), e, `${where} is JSON`)
    }
  })

  test('the editor shows the usual vector expressions, not JSON', function (assert) {
    const visual = [
      'expressions.json plan-pro gate',
      'expressions.json seats-gt-5 gate',
      'expressions.json pro-or-team-3-seats gate',
      'expressions.json expr-pct gate',
      'expressions.json not-pro gate',
      'expressions.json lte-seats gate',
      'expressions.json name-before-m gate',
      'expressions.json after-launch gate',
      'variants.json theme rule beta',
      'variants.json theme rule enterprise',
      'variants.json layout rule loop',
      'variants.json segment beta-testers',
      'variants.json segment loop-a',
    ]
    const byName = new Map(ALL)
    for (const where of visual) {
      assert.ok(byName.has(where), `${where} is in the vectors`)
      assert.notOk(fromExpression(byName.get(where)!) instanceof Raw, `${where} is visual`)
    }
  })

  test('reads each comparison operator', function (assert) {
    for (const operator of [
      'Equal',
      'NotEqual',
      'GreaterThan',
      'GreaterThanOrEqualTo',
      'LessThan',
      'LessThanOrEqualTo',
    ] as const) {
      const node = fromExpression({ [operator]: [{ Property: 'seats' }, 5] })
      assert.ok(node instanceof Condition, operator)
      const c = node as Condition
      assert.deepEqual(
        [c.property, c.operator, c.type, c.value],
        ['seats', operator, 'number', '5'],
        operator,
      )
      assert.deepEqual(toExpression(c), { [operator]: [{ Property: 'seats' }, 5] }, operator)
    }
  })

  test('keeps the type of the value', function (assert) {
    const read = (v: string | number | boolean) =>
      fromExpression({ Equal: [{ Property: 'p' }, v] }) as Condition
    assert.deepEqual([read('pro').type, read('pro').value], ['string', 'pro'])
    assert.deepEqual([read('5').type, read('5').value], ['string', '5'])
    assert.deepEqual([read(1.5).type, read(1.5).value], ['number', '1.5'])
    assert.deepEqual([read(true).type, read(true).value], ['boolean', 'true'])

    const c = new Condition('seats', 'GreaterThan', 'number', ' 10 ')
    assert.deepEqual(toExpression(c), { GreaterThan: [{ Property: 'seats' }, 10] })
    c.type = 'string'
    assert.deepEqual(toExpression(c), { GreaterThan: [{ Property: 'seats' }, ' 10 '] })
    c.type = 'boolean'
    c.value = 'false'
    assert.deepEqual(toExpression(c), { GreaterThan: [{ Property: 'seats' }, false] })
  })

  test('reads groups, which can nest', function (assert) {
    const e: Expression = {
      Any: [{ All: [{ Equal: [{ Property: 'plan' }, 'pro'] }, { Segment: 'beta' }] }, true],
    }
    const node = fromExpression(e) as Group
    assert.strictEqual(node.op, 'Any')
    assert.ok(node.children[0] instanceof Group)
    assert.ok((node.children[0] as Group).children[1] instanceof SegmentRef)
    assert.ok(node.children[1] instanceof Raw, 'a literal in a group is JSON')
    assert.deepEqual(toExpression(node), e)
  })

  test('reads segments, percentages and times', function (assert) {
    const segment = fromExpression({ Segment: 'beta' }) as SegmentRef
    assert.strictEqual(segment.name, 'beta')

    const pct = fromExpression({ PercentageOfActors: [{ Property: 'flipper_id' }, 25] })
    assert.ok(pct instanceof Percentage)
    assert.deepEqual(
      [(pct as Percentage).property, (pct as Percentage).percentage],
      ['flipper_id', '25'],
    )

    const time = fromExpression({ LessThan: [{ Now: [] }, { Time: '2027-01-01T00:00:00Z' }] })
    assert.ok(time instanceof TimeCondition)
    assert.deepEqual(
      [(time as TimeCondition).operator, (time as TimeCondition).at],
      ['LessThan', '2027-01-01T00:00:00Z'],
    )
    assert.deepEqual(toExpression(time), {
      LessThan: [{ Now: [] }, { Time: '2027-01-01T00:00:00Z' }],
    })
  })

  test('opens other forms as JSON, so it does not change them', function (assert) {
    const others: Expression[] = [
      { Equal: [{ Property: ['plan'] }, 'pro'] },
      { Equal: [{ Property: 'plan' }, null] },
      { Equal: [{ Property: 'a' }, { Property: 'b' }] },
      { Equal: [{ Number: { Property: 'seats' } }, 10] },
      { Equal: [{ Property: 'a' }, 'b', 'c'] },
      { Segment: ['beta'] },
      { PercentageOfActors: [{ Property: 'id' }, '25'] },
      { Equal: [{ Now: [] }, { Time: 0 }] },
      { All: { Segment: 'beta' } },
      { Equal: [1, 2], Any: [] },
      { Unknown: [] },
      true,
      null,
      'text',
    ]
    for (const e of others) {
      assert.ok(fromExpression(e) instanceof Raw, JSON.stringify(e))
      assert.deepEqual(roundTrip(e), e, JSON.stringify(e))
    }
  })

  test('opens a stored value that the editor would refuse as JSON, so a save still works', function (assert) {
    const stored: Expression[] = [
      { LessThan: [{ Now: [] }, { Time: '2026-06-01' }] },
      { PercentageOfActors: [{ Property: 'id' }, 150] },
      { Equal: [{ Property: '' }, 'x'] },
      { Segment: '' },
    ]
    for (const e of stored) {
      assert.ok(fromExpression(e) instanceof Raw, JSON.stringify(e))
      assert.deepEqual(roundTrip(e), e, JSON.stringify(e))
    }
  })

  test('the vector expressions that writers accept have no problems', function (assert) {
    for (const [where, e] of ALL) {
      if (where.startsWith('refused-by-writers.json')) continue
      assert.deepEqual(problems(fromExpression(e)), [], where)
    }
  })

  test('refuses an empty group, as a writer must', function (assert) {
    for (const v of Object.values(VECTORS)) {
      const refused = v as { schemaValid?: boolean; flagSet?: FlagSet }
      if (refused.schemaValid !== false) continue
      for (const flag of Object.values(refused.flagSet!.flags))
        assert.deepEqual(problems(fromExpression(flag.gates!.expression!)), [
          'A group needs at least one condition.',
        ])
    }
    assert.deepEqual(problems(new Group('All', [new Group('Any', [])])), [
      'A group needs at least one condition.',
    ])
  })

  test('refuses an empty property, a bad number and a bad time', function (assert) {
    assert.deepEqual(problems(new Condition(' ', 'Equal', 'string', 'x')), [
      'Each condition needs a property name.',
    ])
    assert.deepEqual(problems(new Condition('seats', 'Equal', 'number', 'ten')), [
      '"ten" is not a number.',
    ])
    assert.deepEqual(problems(new Condition('seats', 'Equal', 'number', ' ')), [
      '"" is not a number.',
    ])
    assert.deepEqual(problems(new Percentage('flipper_id', '101')), [
      'A percentage is a number from 0 to 100.',
    ])
    assert.deepEqual(problems(new Percentage('', '5')), ['Each condition needs a property name.'])
    assert.deepEqual(problems(new SegmentRef('')), ['Pick a segment.'])
    assert.deepEqual(problems(new TimeCondition('LessThan', 'soon')), [
      'Use a time like 2027-01-01T00:00:00Z.',
    ])
    assert.deepEqual(problems(new Raw('{"Equal": [')), ['The JSON is not valid.'])
    assert.deepEqual(problems(null), [])
    assert.deepEqual(
      problems(new Condition('seats', 'Equal', 'number', '5')),
      [],
      'a good condition has no problems',
    )
  })

  test('checks JSON against the expression schema', function (assert) {
    assert.strictEqual(checkExpression({ Equal: [{ Property: 'a' }, 1] }), null)
    assert.strictEqual(checkExpression(null), null)
    assert.strictEqual(checkExpression([1]), 'An expression is a value or a function call.')
    assert.strictEqual(
      checkExpression({ Equal: [1, 1], Any: [true] }),
      'A function call is an object with one key.',
    )
    assert.strictEqual(checkExpression({ Like: ['a'] }), 'Unknown function "Like".')
    assert.strictEqual(
      checkExpression({ Any: [true, { All: [] }] }),
      '"All" needs at least one argument.',
    )
    assert.deepEqual(problems(new Raw('{"Like": 1}')), ['Unknown function "Like".'])
  })

  test('describes an expression in words', function (assert) {
    assert.strictEqual(
      describe(
        fromExpression({
          All: [
            { Any: [{ Equal: [{ Property: 'plan' }, 'pro'] }, { Segment: 'beta' }] },
            { GreaterThanOrEqualTo: [{ Property: 'seats' }, 3] },
            { PercentageOfActors: [{ Property: 'flipper_id' }, 25] },
          ],
        }),
      ),
      '(plan = "pro" or in segment beta) and seats ≥ 3 and 25% of flipper_id',
    )
    assert.strictEqual(
      describe(fromExpression({ Boolean: { Property: 'beta' } })),
      'a JSON expression',
    )
  })

  test('finds the flags that use a segment', function (assert) {
    const set: FlagSet = {
      environment: 'test',
      flags: {
        a: { key: 'a', gates: { expression: { Any: [{ Segment: 'beta' }] } } },
        b: {
          key: 'b',
          rules: [{ id: 'r', expression: { Segment: 'beta' }, serve: { variation: 'on' } }],
        },
        c: {
          key: 'c',
          schedule: [
            { at: '2027-01-01T00:00:00Z', set: { gates: { expression: { Segment: 'beta' } } } },
          ],
        },
        d: { key: 'd', gates: { expression: { Segment: 'other' } } },
      },
      segments: { beta: true, wrapper: { Segment: 'beta' } },
    }
    assert.deepEqual(segmentUsers(set, 'beta'), { flags: ['a', 'b', 'c'], segments: ['wrapper'] })
    assert.deepEqual(segmentUsers(set, 'nobody'), { flags: [], segments: [] })
  })

  const id = (value: unknown): Expression =>
    ({ Equal: [{ Property: 'flipper_id' }, value] }) as Expression

  test('makes the expression of an actor list', function (assert) {
    assert.deepEqual(actorListExpression(['user:1', 'user:7']), {
      Any: [id('user:1'), id('user:7')],
    })
    assert.deepEqual(
      actorListExpression(['org:2', 'user:1', 'org:2']),
      { Any: [id('org:2'), id('user:1')] },
      'it keeps the order and removes a duplicate',
    )
  })

  test('reads the ids of an actor list, and of no other expression', function (assert) {
    assert.deepEqual(actorListOf({ Any: [id('user:1'), id('user:7')] }), ['user:1', 'user:7'])
    assert.deepEqual(actorListOf({ Any: [id('user:1')] }), ['user:1'], 'one id')
    assert.deepEqual(actorListOf(actorListExpression(['a', 'b'])), ['a', 'b'], 'a round trip')

    const not: [string, Expression][] = [
      ['an empty Any', { Any: [] }],
      ['a mixed Any', { Any: [id('user:1'), { Equal: [{ Property: 'plan' }, 'pro'] }] }],
      ['an All', { All: [id('user:1'), id('user:7')] }],
      ['a nested group', { Any: [id('user:1'), { Any: [id('user:7')] }] }],
      ['a value that is not a string', { Any: [id('user:1'), id(7)] }],
      ['another operator', { Any: [{ NotEqual: [{ Property: 'flipper_id' }, 'user:1'] }] }],
      ['one condition with no Any', id('user:1')],
      // The builder reads the property on the left only, so the list does the same.
      [
        'the operands in the other order',
        { Any: [{ Equal: ['user:1', { Property: 'flipper_id' }] }] },
      ],
      ['three operands', { Any: [{ Equal: [{ Property: 'flipper_id' }, 'user:1', 'x'] }] }],
      ['a value', true],
      ['null', null],
    ]
    for (const [what, e] of not) assert.strictEqual(actorListOf(e), null, what)
  })

  test('knows a tree that has no content', function (assert) {
    assert.true(isBlank(null))
    assert.true(isBlank(new Group('All', [])))
    assert.true(isBlank(new Group('All', [new Condition('', 'Equal', 'string', ' ')])))
    assert.false(isBlank(new Group('All', [new Condition('plan', 'Equal', 'string', '')])))
    assert.false(isBlank(new Group('All', [new SegmentRef('')])))
    assert.false(isBlank(new Raw('true')))
  })
})
