# Flags

Declare the flags in code. Then a wrong key, or a default of the wrong type, is a compile error.

```ts
import { defineFlags } from '@benchdog-ts/core'

export const flags = defineFlags({
  'new-checkout': { type: 'boolean' },
  theme: { type: 'string', variations: ['classic', 'ocean'] },
  price: { type: 'number' },
})
```

## A flag in the store

A flag in the store has gates, rules and a fallthrough. A boolean flag needs only a key:
`{ "key": "new-checkout" }` is off for everyone.

## Gates

| Gate                 | On when                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `boolean`            | Always.                                                                                      |
| `actors`             | The actor id is in the list.                                                                 |
| `groups`             | A group that your code registers is true for the actor.                                      |
| `expression`         | A Flipper expression is true, for example `{"Equal": [{"Property": "plan"}, "pro"]}`.        |
| `percentageOfActors` | The bucket of the actor is below the percentage. The same actor always gets the same answer. |
| `percentageOfTime`   | A random number is below the percentage.                                                     |

## Groups

A group is a function that your code registers. Give the same groups to the client and to the
admin API:

```ts
const groups = { staff: actor => actor.id.endsWith('@example.com') }
const flagsClient = createBenchdog({ store, environment: 'production', flags, groups })
```

If the predicates are slow, compute the groups of the actor once for each request with
`groupsFor(actor)`. Give them to each evaluation as `memberOf`. With `memberOf`, the evaluator does
not call the predicates.

```ts
const memberOf = flagsClient.groupsFor(actor)
flagsClient.enabled('new-checkout', actor, { memberOf })
```

## Owners

A flag can have an `owner`: the team, person or email that owns it, from 1 to 200 characters. The
owner has no effect on evaluation. The dashboard shows it, and you can search the flags by owner.

The full rules are in [the specification](https://ember-workbench.dev/benchdog/docs/prd/2026-12-01-benchdog-spec/index.html).
