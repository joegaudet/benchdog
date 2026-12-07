# Evaluation

Evaluation has an order:

1. The kill switch (`enabled: false`).
2. The prerequisites.
3. The boolean, actor, group and expression gates.
4. The rules.
5. The percentage gates.
6. The fallthrough.

The first step that decides gives the result. The result has the value, the variation, an
OpenFeature reason and the step that decided.

```ts
flagsClient.details('new-checkout', { id: 'user:42' })
// { value: true, variation: 'on', reason: 'SPLIT', gate: 'percentageOfActors' }
```

Evaluation does no I/O: the client keeps a snapshot of the environment in memory.

## Try it

The evaluator below runs the real `evaluate` function of `@benchdog-ts/core`, in this page. Change
the actor id, the actor list or the percentage. Then read the reason and the gate. Clear the actor
id to see the percentage gate stop. With no actor, there is no bucket.

<LiveEvaluator />

## The bucket

The percentage-of-actors gate uses Flipper's bucket function: `crc32(key + id) % 100000`. The bucket
of an actor does not change. Thus a ramp from 10% to 25% keeps the first 10% of actors.

## Without a client

`evaluate` takes a flag set, a key, a context and a default. It never throws: a problem gives
the default with the reason `ERROR`.

```ts
import { evaluate } from '@benchdog-ts/core'

evaluate(flagSet, 'new-checkout', { actor: { id: 'user:42' } }, false)
```

The full rules are in [the specification](https://ember-workbench.dev/benchdog/docs/prd/2026-12-01-benchdog-spec/index.html).
The TypeScript, Ruby and Python cores pass the same test vectors.
