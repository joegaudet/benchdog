import { module, test } from 'qunit'
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

import { codeLink } from 'benchdog-dashboard/code-links'
import type { CodeLinkInput } from 'benchdog-dashboard/code-links'

const SHA = '3f9a2c1d8e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c'
const BASE: CodeLinkInput = {
  file: '/app/app/services/payment_service.rb',
  line: 27,
  releaseName: '1.2',
  release: {
    repositoryUrl: 'https://github.com/alder/shop',
    commit: SHA,
    pathMaps: [{ from: '/app/', to: 'api/' }],
  },
  hosts: {},
  editor: { id: 'vscode', root: '/Users/you/alder/shop' },
}

/** The code link of a file and a line, as a harness: each part as text. */
class CodeLinkHarness extends ComponentHarness {
  static create(): CodeLinkHarness {
    return new CodeLinkHarness({ driver: 'none' })
  }

  /** `<path> | <host url or -> | <host name or -> | <editor url or -> | <hint>`. */
  async link(over: Partial<CodeLinkInput>): Promise<string> {
    const l = codeLink({ ...BASE, ...over })
    return [
      l.path,
      l.host?.url ?? '-',
      l.host?.name ?? '-',
      l.editor?.url ?? '-',
      l.hint || '-',
    ].join(' | ')
  }
}

const host: Selector = testId('code-link')
Harness({ host })(
  CodeLinkHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

// Phase 31d, WI-11: the code link of a frame, a span or a log (FR-15, NFR-4 of the code links PRD).
module('Unit | code links', function () {
  test('GitHub at the commit, with the path map of the service, and the editor (FR-15)', async function () {
    await CodeLinkHarness.create()
      .link({})
      .should.equal(
        `api/app/services/payment_service.rb | https://github.com/alder/shop/blob/${SHA}/api/app/services/payment_service.rb#L27 | GitHub | vscode://file/Users/you/alder/shop/api/app/services/payment_service.rb:27 | -`,
      )
  })

  test('GitLab has its own form (FR-15)', async function () {
    await CodeLinkHarness.create()
      .link({
        release: {
          repositoryUrl: 'https://gitlab.com/alder/shop',
          commit: SHA,
          pathMaps: [{ from: '/app/', to: 'api/' }],
        },
      })
      .should.equal(
        `api/app/services/payment_service.rb | https://gitlab.com/alder/shop/-/blob/${SHA}/api/app/services/payment_service.rb#L27 | GitLab | vscode://file/Users/you/alder/shop/api/app/services/payment_service.rb:27 | -`,
      )
  })

  test('a frame in node_modules gets no host link (FR-15)', async function () {
    await CodeLinkHarness.create()
      .link({ file: 'node_modules/ember-source/dist/index.js', line: 3 })
      .should.equal(
        'node_modules/ember-source/dist/index.js | - | - | vscode://file/Users/you/alder/shop/node_modules/ember-source/dist/index.js:3 | -',
      )
  })

  test('a host that is not allowed gets the editor icon only (NFR-4)', async function () {
    await CodeLinkHarness.create()
      .link({ release: { repositoryUrl: 'https://evil.example/x', commit: SHA, pathMaps: [] } })
      .should.equal(
        'app/app/services/payment_service.rb | - | - | vscode://file/Users/you/alder/shop/app/app/services/payment_service.rb:27 | Set the repository of release 1.2 to link to GitHub',
      )
  })

  test('a release with no code metadata shows the path and a hint (FR-15)', async function () {
    await CodeLinkHarness.create()
      .link({ release: null, editor: null })
      .should.equal(
        'app/app/services/payment_service.rb | - | - | - | Set the repository of release 1.2 to link to GitHub',
      )
  })

  test('a host of the server config gets its kind', async function () {
    await CodeLinkHarness.create()
      .link({
        release: { repositoryUrl: 'https://git.alder.example/shop', commit: SHA, pathMaps: [] },
        hosts: { 'git.alder.example': 'gitlab' },
        editor: null,
      })
      .should.equal(
        `app/app/services/payment_service.rb | https://git.alder.example/shop/-/blob/${SHA}/app/app/services/payment_service.rb#L27 | GitLab | - | -`,
      )
  })
})
