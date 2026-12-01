// The live demo: the real admin API and a store in memory, in the browser. The site and the guide
// use it through `<meta name="benchdog-api" content="demo:memory">`. Nothing leaves the page.
import { createAdminApi } from '@benchdog-ts/admin-api'
import { MemoryStore } from '@benchdog-ts/core'
import type { Flag } from '@benchdog-ts/core'
import type { References } from '@benchdog-ts/admin-api'

const SEED: [string, Flag, string][] = [
  [
    'staging',
    {
      key: 'new-checkout',
      owner: 'Payments Team',
      gates: { percentageOfActors: 25 },
      tags: ['client'],
    },
    'Start the ramp',
  ],
  [
    'staging',
    { key: 'dark-mode', owner: 'ana@example.com', gates: { boolean: true }, tags: ['client'] },
    'Ship dark mode',
  ],
  [
    'staging',
    {
      key: 'search-v2',
      owner: 'Search Team',
      gates: { actors: ['user:1', 'user:7'], groups: ['staff'] },
    },
    'Staff first',
  ],
  ['staging', { key: 'legacy-export', enabled: false }, 'Incident 812'],
  [
    'staging',
    {
      key: 'pricing-page',
      owner: 'Growth Team',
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
  ],
  ['production', { key: 'dark-mode', gates: { boolean: true } }, 'Ship dark mode'],
]

// What `benchdog refs --json` prints for a small shop. No code uses `legacy-export`.
const REFERENCES: References = {
  root: '/Users/you/code/shop',
  generatedAt: '2026-12-01T09:30:00.000Z',
  references: {
    'new-checkout': [
      {
        file: 'app/controllers/checkout_controller.rb',
        line: 14,
        text: "if Benchdog.enabled?('new-checkout', current_user)",
      },
      {
        file: 'app/controllers/checkout_controller.rb',
        line: 52,
        text: "redirect_to new_checkout_path if Benchdog.enabled?('new-checkout', current_user)",
      },
      {
        file: 'frontend/app/components/cart-summary.gts',
        line: 31,
        text: '{{#if (flag "new-checkout")}}',
      },
    ],
    'dark-mode': [
      {
        file: 'frontend/app/routes/application.ts',
        line: 18,
        text: "document.body.classList.toggle('dark', this.flags.isEnabled('dark-mode'))",
      },
    ],
    'search-v2': [
      {
        file: 'app/services/search.rb',
        line: 7,
        text: "return SearchV2.new(query) if Benchdog.enabled?('search-v2', user)",
      },
      {
        file: 'frontend/app/components/search-box.gts',
        line: 9,
        text: '{{#if (flag "search-v2")}}',
      },
    ],
    'pricing-page': [
      {
        file: 'app/views/pricing/show.html.erb',
        line: 3,
        text: "<% if Benchdog.variation('pricing-page', current_user) == 'simple' %>",
      },
    ],
    'legacy-export': [],
  },
}

/** A fetch function that sends each request to an admin API in this page. */
export async function demoFetch(
  base: string,
): Promise<(url: string, init: RequestInit) => Promise<Response>> {
  const store = new MemoryStore()
  for (const [env, flag, reason] of SEED) {
    await store.write(
      env,
      { kind: 'putFlag', flag },
      { actor: { id: 'demo', name: 'Demo' }, source: 'code', reason },
    )
  }
  const handle = createAdminApi({
    store,
    environments: [{ name: 'staging', promotesTo: 'production' }, { name: 'production' }],
    authenticate: () => ({ id: 'you', name: 'You' }),
    roleFor: () => 'admin',
    references: REFERENCES,
    basePath: new URL(base).pathname,
  })
  return (url, init) => handle(new Request(url, init))
}
