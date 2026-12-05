import type { PlayContext } from '@jig-ts/harnessed'
import type { CodeHostKind, ReleaseCodeRecord } from '@benchdog-ts/core'

import ReleaseCode from 'benchdog-dashboard/components/release-code'
import { ReleaseCodeHarness } from '../harnesses/observe.ts'

const code: { releases: ReleaseCodeRecord[]; codeHosts: Record<string, CodeHostKind> } = {
  releases: [
    {
      release: '1.2',
      service: 'shop-api',
      repositoryUrl: 'https://github.com/alder/shop',
      commit: '3f9a2c1d8e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c',
      pathMaps: [{ from: '/app/', to: 'api/' }],
      updatedAt: '2026-12-05T19:50:00.000Z',
    },
    {
      release: '1.2',
      service: 'shop-web',
      repositoryUrl: 'https://github.com/alder/shop',
      commit: '3f9a2c1d8e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c',
      pathMaps: [{ from: 'src/', to: 'web/src/' }],
      updatedAt: '2026-12-05T19:50:00.000Z',
    },
  ],
  codeHosts: {},
}

const saved = () => undefined

export const story = {
  name: 'Observe/Code links of a release',
  parameters: { order: 9 },
  harness: ReleaseCodeHarness,
  play: async ({ env }: PlayContext<ReleaseCodeHarness>) => {
    const view = new ReleaseCodeHarness(env)
    await view
      .rows()
      .should.eql([
        '1.2 shop-api https://github.com/alder/shop 3f9a2c1 /app/ → api/',
        '1.2 shop-web https://github.com/alder/shop 3f9a2c1 src/ → web/src/',
      ])
    await view.form().fill('Commit', 'main')
    await view.form().submit()
    await view
      .fieldErrors()
      .should.eql([
        'Type the release, as the SDK sends it (for example 1.2).',
        'Type the service, as the SDK sends it in service.name (for example shop-api).',
        'Type the commit: 7 to 40 hex digits.',
        'Say why you set the code links. It goes in the audit log.',
      ])
  },
}

export const template = <template><ReleaseCode @code={{code}} @onSaved={{saved}} /></template>
