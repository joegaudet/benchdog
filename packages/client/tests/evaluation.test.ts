import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { it } from 'vitest'

import { createClient } from '../src/index.js'
import type { BrowserClient } from '../src/index.js'

/** A client with a payload in memory, and the evaluations that it reports, as a harness. */
class EvaluationHarness extends ComponentHarness {
  static create(): EvaluationHarness {
    const harness = new EvaluationHarness({ driver: 'none' })
    harness.client = createClient({
      payload: {
        generatedAt: '2026-12-01T00:00:00Z',
        flags: {
          checkout: { value: 'blue', variation: 'blue' },
          search: { value: true, variation: 'on' },
        },
      },
      onEvaluation: (key, variation) => void harness.seen.push(`${key} ${String(variation)}`),
    })
    return harness
  }

  client!: BrowserClient<Record<string, never>>
  seen: string[] = []

  /** Reads flags, and gives each evaluation that the client reported. */
  async read(): Promise<string[]> {
    this.client.value('checkout' as never, 'red' as never)
    this.client.enabled('search' as never)
    this.client.enabled('missing' as never)
    this.client.override('checkout' as never, 'green' as never)
    this.client.value('checkout' as never, 'red' as never)
    return this.seen
  }
}
Harness({ host: testId('benchdog-evaluation') as Selector })(
  EvaluationHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

it('reports each read of a flag in the payload, but not of an override', async () => {
  await EvaluationHarness.create().read().should.eql(['checkout blue', 'search on'])
})
