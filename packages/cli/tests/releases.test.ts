import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { describe, it } from 'vitest'

import { parsePathMap, setReleaseCode } from '../src/index.js'
import type { ReleaseSetOptions } from '../src/index.js'

const SHA = '3f9a2c1d8e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c'

/** `benchdog releases set` against a fake API and a fake git, as a harness. */
class ReleasesSetHarness extends ComponentHarness {
  static create(git: Record<string, string> = {}, status = 200): ReleasesSetHarness {
    const harness = new ReleasesSetHarness({ driver: 'none' })
    harness.git = git
    harness.status = status
    return harness
  }

  git: Record<string, string> = {}
  status = 200
  requests: string[] = []

  /** Runs the command, and gives the line that it prints, or the error. */
  async run(extra: Partial<ReleaseSetOptions> = {}): Promise<string> {
    try {
      return await setReleaseCode({
        api: 'https://shop.example/benchdog/api/',
        environment: 'staging',
        release: '1.2',
        service: 'shop-api',
        pathMaps: [],
        reason: 'CI build 812',
        git: args => {
          const out = this.git[args.join(' ')]
          if (out === undefined) throw new Error(`git ${args.join(' ')} failed`)
          return out
        },
        ...extra,
        fetch: async (url, init) => {
          const auth = (init?.headers as Record<string, string>).authorization ?? '-'
          this.requests.push(`${init?.method} ${String(url)} ${auth} ${String(init?.body)}`)
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>
          return this.status === 200
            ? Response.json({ ...body, commit: String(body.commit).toLowerCase() })
            : Response.json(
                { title: '"repositoryUrl" must be an https URL' },
                { status: this.status },
              )
        },
      })
    } catch (e) {
      return (e as Error).message
    }
  }

  async sent(): Promise<string[]> {
    return this.requests
  }

  /** A `--path-map` value as a path map, or `null`. */
  async pathMap(text: string): Promise<{ from: string; to: string } | null> {
    return parsePathMap(text)
  }
}

const host: Selector = testId('benchdog-cli')
Harness({ host })(
  ReleasesSetHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

describe('benchdog releases set (FR-11)', () => {
  it('sends the repository, the commit and the path maps with the reason, and prints one line', async () => {
    const h = ReleasesSetHarness.create()
    await h
      .run({
        repositoryUrl: 'https://github.com/alder/shop',
        commit: SHA,
        pathMaps: [{ from: '/app/', to: 'api/' }],
        token: 't0ken',
      })
      .should.equal('shop-api 1.2 → https://github.com/alder/shop @ 3f9a2c1 (1 path map)')
    await h
      .sent()
      .should.eql([
        `PUT https://shop.example/benchdog/api/observe/releases/1.2 Bearer t0ken {"environment":"staging","service":"shop-api","repositoryUrl":"https://github.com/alder/shop","commit":"${SHA}","pathMaps":[{"from":"/app/","to":"api/"}],"reason":"CI build 812"}`,
      ])
  })

  it('reads the remote and the commit from git, and changes an SSH remote to https', async () => {
    const h = ReleasesSetHarness.create({
      'remote get-url origin': 'git@github.com:alder/shop.git\n',
      'rev-parse HEAD': `${SHA}\n`,
    })
    await h
      .run({
        pathMaps: [
          { from: '/app/', to: 'api/' },
          { from: '/', to: 'x/' },
        ],
      })
      .should.equal('shop-api 1.2 → https://github.com/alder/shop @ 3f9a2c1 (2 path maps)')
  })

  it('sends no repository when git has no remote, and no path maps', async () => {
    const h = ReleasesSetHarness.create({ 'rev-parse HEAD': `${SHA}\n` })
    await h.run().should.equal(`shop-api 1.2 → (no repository) @ 3f9a2c1 (0 path maps)`)
  })

  it('gives the problem of the API', async () => {
    const h = ReleasesSetHarness.create({}, 422)
    await h
      .run({ repositoryUrl: 'https://github.com/alder/shop', commit: SHA })
      .should.equal('shop-api 1.2: the API answered 422 "repositoryUrl" must be an https URL')
  })

  it('reads a path map as from=to', async () => {
    const h = ReleasesSetHarness.create()
    await h.pathMap('/app/=api/').should.eql({ from: '/app/', to: 'api/' })
    await h.pathMap('/=web/').should.eql({ from: '/', to: 'web/' })
    await h.pathMap('nothing').should.equal(null)
  })
})
