import { module, test } from 'qunit'

import { fromExpression } from 'benchdog-dashboard/expression-model'
import { inFlagChip, inWords, whoGetsIt } from 'benchdog-dashboard/summary'

module('Unit | summary', function () {
  test('says who gets a flag, one line for each gate', function (assert) {
    assert.deepEqual(whoGetsIt({ key: 'a', enabled: false, gates: { boolean: true } }), [
      { lead: 'No one', text: 'The flag is not enabled.', muted: true },
    ])
    assert.deepEqual(whoGetsIt({ key: 'a', gates: { boolean: true, actors: ['user:1'] } }), [
      { lead: 'All', text: 'actors: the flag is on for everyone' },
    ])
    assert.deepEqual(whoGetsIt({ key: 'a' }), [
      { lead: 'No one', text: 'No gate is set.', muted: true },
    ])
    assert.deepEqual(whoGetsIt({ key: 'a', gates: { percentageOfActors: 10 } }), [
      { lead: '10%', text: 'of all actors' },
    ])
    assert.deepEqual(
      whoGetsIt({
        key: 'a',
        gates: {
          actors: ['user:1', 'user:2'],
          groups: ['staff'],
          percentageOfActors: 25,
          percentageOfTime: 5,
          expression: { Segment: 'beta' },
        },
        rules: [{ id: 'r', expression: { Segment: 'beta' }, serve: { variation: 'on' } }],
      }),
      [
        { lead: '2', text: 'actors by id' },
        { lead: '1', text: 'group: staff' },
        { lead: '25%', text: 'of all other actors' },
        { lead: '5%', text: 'of all checks' },
        { lead: '+', text: '1 expression gate, 1 rule', muted: true },
      ],
    )
  })

  test('says an expression in plain words', function (assert) {
    const words = (e: Parameters<typeof fromExpression>[0]) => inWords(fromExpression(e))
    assert.strictEqual(words({ Equal: [{ Property: 'plan' }, 'pro'] }), 'plan is pro.')
    assert.strictEqual(
      words({
        All: [
          { Equal: [{ Property: 'plan' }, 'pro'] },
          {
            Any: [
              { Equal: [{ Property: 'country' }, 'CA'] },
              { Equal: [{ Property: 'country' }, 'US'] },
            ],
          },
          { Segment: 'beta-testers' },
          { PercentageOfActors: [{ Property: 'flipper_id' }, 25] },
          { GreaterThanOrEqualTo: [{ Now: [] }, { Time: '2027-01-01T00:00:00Z' }] },
        ],
      }),
      'plan is pro, and country is CA or country is US, and the actor is in beta-testers, for 25% of actors, from 2027-01-01T00:00:00Z.',
    )
    assert.strictEqual(
      words({
        Any: [
          {
            All: [
              { GreaterThan: [{ Property: 'seats' }, 5] },
              { NotEqual: [{ Property: 'eu' }, true] },
            ],
          },
          { PercentageOfActors: [{ Property: 'org_id' }, 10] },
        ],
      }),
      '(seats is more than 5, and eu is not true) or for 10% of actors by org_id.',
    )
    assert.strictEqual(
      words({ Equal: [{ Number: { Property: 'n' } }, 1] }),
      'a JSON expression matches.',
    )
  })

  test('puts a flag in the chips of the Flags page', function (assert) {
    const chips = (flag: Parameters<typeof inFlagChip>[1], stale = false) =>
      (['rolling', 'on', 'off', 'stale'] as const).filter(chip =>
        inFlagChip(chip, flag, { lastEvaluatedAt: null, lastVariation: null, count: 0, stale }),
      )
    assert.deepEqual(chips({ key: 'a', gates: { percentageOfActors: 50 } }), ['rolling'])
    assert.deepEqual(chips({ key: 'a', gates: { percentageOfActors: 100 } }), ['on'])
    assert.deepEqual(chips({ key: 'a', gates: { boolean: true } }), ['on'])
    assert.deepEqual(chips({ key: 'a', enabled: false, gates: { percentageOfTime: 5 } }), ['off'])
    assert.deepEqual(chips({ key: 'a' }, true), ['off', 'stale'])
    assert.deepEqual(chips({ key: 'a', gates: { actors: ['user:1'] } }), [])
  })
})
