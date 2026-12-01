// A local demo: the built dashboard and the real admin API on a store in memory, with some
// flags. Everyone is signed in as an admin. Run `pnpm build` first, then `pnpm dashboard:demo`.
import { MemoryStore } from '@benchdog-ts/core'
import { dashboardDir } from '@benchdog-ts/dashboard'
import { benchdog } from '@benchdog-ts/express'
import express from 'express'

const store = new MemoryStore()
const who = reason => ({ actor: { id: 'joe', name: 'Joe' }, source: 'code', reason })
const seed = (env, flag, reason) => store.write(env, { kind: 'putFlag', flag }, who(reason))

await seed(
  'staging',
  { key: 'new-checkout', gates: { percentageOfActors: 25 }, tags: ['client'] },
  'Start the ramp',
)
await seed(
  'staging',
  { key: 'dark-mode', gates: { boolean: true }, tags: ['client'] },
  'Ship dark mode',
)
await seed(
  'staging',
  { key: 'search-v2', gates: { actors: ['user:1', 'user:7'], groups: ['staff'] } },
  'Staff first',
)
await seed('staging', { key: 'legacy-export', enabled: false }, 'Incident 812')
await seed(
  'staging',
  {
    key: 'pricing-page',
    type: 'string',
    variations: [
      { key: 'classic', value: 'classic' },
      { key: 'simple', value: 'simple' },
    ],
    offVariation: 'classic',
    onVariation: 'simple',
    fallthrough: {
      rollout: [
        { variation: 'classic', weight: 50 },
        { variation: 'simple', weight: 50 },
      ],
    },
  },
  'A/B test the pricing page',
)
await seed('production', { key: 'dark-mode', gates: { boolean: true } }, 'Ship dark mode')

const app = express()
app.use(
  '/benchdog/api',
  benchdog({
    store,
    environments: [{ name: 'staging', promotesTo: 'production' }, { name: 'production' }],
    authenticate: () => ({ id: 'joe', name: 'Joe' }),
    roleFor: () => 'admin',
  }),
)
app.use('/benchdog', express.static(dashboardDir))
const port = Number(process.env.PORT ?? 4600)
app.listen(port, '127.0.0.1', () =>
  console.log(`Benchdog demo: http://127.0.0.1:${port}/benchdog/`),
)
