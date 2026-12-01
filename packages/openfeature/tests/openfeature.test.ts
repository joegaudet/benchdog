import { MemoryStore, createBenchdog } from '@benchdog-ts/core'
import type { Flag } from '@benchdog-ts/core'
import { createClient } from '@benchdog-ts/client'
import { OpenFeature as ServerOpenFeature } from '@openfeature/server-sdk'
import { OpenFeature as WebOpenFeature } from '@openfeature/web-sdk'
import { afterEach, describe, expect, it } from 'vitest'

import { BenchdogServerProvider, BenchdogWebProvider } from '../src/index.js'

const who = { actor: { id: 'joe' }, source: 'api' as const }

afterEach(async () => {
  await ServerOpenFeature.clearProviders()
  await WebOpenFeature.clearProviders()
})

describe('BenchdogServerProvider', () => {
  const seed = async (...flags: Flag[]) => {
    const store = new MemoryStore()
    for (const flag of flags) await store.write('production', { kind: 'putFlag', flag }, who)
    const benchdog = createBenchdog({ store, environment: 'production' })
    await benchdog.ready()
    return benchdog
  }

  it('evaluates with the targeting key as the actor id, and the other fields as attributes', async () => {
    const benchdog = await seed(
      { key: 'new-checkout', gates: { actors: ['user:1'] } },
      { key: 'pro', gates: { expression: { Equal: [{ Property: 'plan' }, 'pro'] } } },
    )
    await ServerOpenFeature.setProviderAndWait(new BenchdogServerProvider(benchdog))
    const client = ServerOpenFeature.getClient()

    const details = await client.getBooleanDetails('new-checkout', false, {
      targetingKey: 'user:1',
    })
    expect(details).toMatchObject({ value: true, variant: 'on', reason: 'TARGETING_MATCH' })
    expect(await client.getBooleanValue('new-checkout', false, { targetingKey: 'user:2' })).toBe(
      false,
    )
    expect(await client.getBooleanValue('pro', false, { targetingKey: 'u', plan: 'pro' })).toBe(
      true,
    )
  })

  it('reports a missing flag and a wrong type with OpenFeature error codes', async () => {
    const benchdog = await seed({
      key: 'theme',
      type: 'string',
      variations: [{ key: 'a', value: 'a' }],
      offVariation: 'a',
      onVariation: 'a',
    })
    await ServerOpenFeature.setProviderAndWait(new BenchdogServerProvider(benchdog))
    const client = ServerOpenFeature.getClient()
    expect(await client.getBooleanDetails('nope', true)).toMatchObject({
      value: true,
      errorCode: 'FLAG_NOT_FOUND',
    })
    expect(await client.getBooleanDetails('theme', true)).toMatchObject({
      value: true,
      errorCode: 'TYPE_MISMATCH',
    })
    expect(await client.getStringValue('theme', 'z')).toBe('a')
  })

  it('reads numbers and objects', async () => {
    const benchdog = await seed(
      {
        key: 'price',
        type: 'number',
        variations: [{ key: 'p', value: 9 }],
        offVariation: 'p',
        onVariation: 'p',
      },
      {
        key: 'layout',
        type: 'object',
        variations: [{ key: 'l', value: { columns: 2 } }],
        offVariation: 'l',
        onVariation: 'l',
      },
    )
    await ServerOpenFeature.setProviderAndWait(new BenchdogServerProvider(benchdog))
    const client = ServerOpenFeature.getClient()
    expect(await client.getNumberValue('price', 0)).toBe(9)
    expect(await client.getObjectValue('layout', {})).toEqual({ columns: 2 })
  })
})

describe('BenchdogWebProvider', () => {
  it('reads the server payload in the browser', async () => {
    const client = createClient({
      payload: {
        generatedAt: '2026-12-01T00:00:00Z',
        flags: {
          'new-checkout': { value: true, variation: 'on' },
          theme: { value: 'ocean', variation: 'ocean' },
        },
      },
    })
    await WebOpenFeature.setProviderAndWait(new BenchdogWebProvider(client))
    const of = WebOpenFeature.getClient()
    expect(of.getBooleanDetails('new-checkout', false)).toMatchObject({
      value: true,
      variant: 'on',
      reason: 'CACHED',
    })
    expect(of.getStringValue('theme', 'classic')).toBe('ocean')
    expect(of.getBooleanDetails('nope', false)).toMatchObject({
      value: false,
      errorCode: 'FLAG_NOT_FOUND',
    })
    expect(of.getNumberDetails('theme', 1)).toMatchObject({ value: 1, errorCode: 'TYPE_MISMATCH' })
  })
})
