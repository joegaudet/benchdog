import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { describe, it } from 'vitest'

import { MemoryObserveConfigStore, checkPattern } from '../src/index.js'
import type { ObserveConfigChange, ObserveConfigStore } from '../src/index.js'

/** An Observe config store, as a harness. */
class ObserveConfigHarness extends ComponentHarness {
  static create(store: ObserveConfigStore = new MemoryObserveConfigStore()): ObserveConfigHarness {
    const harness = new ObserveConfigHarness({ driver: 'none' })
    harness.store = store
    return harness
  }

  store!: ObserveConfigStore

  async load(environment: string) {
    return this.store.load(environment)
  }

  async write(environment: string, change: ObserveConfigChange, reason = 'test'): Promise<string> {
    const entry = await this.store.write(environment, change, {
      actor: { id: 'alice' },
      source: 'dashboard',
      reason,
    })
    return `${entry.seq} ${entry.action}`
  }

  /** Each entry as `<seq> <action> <actor> <reason> <before JSON> -> <after JSON>`. */
  async audit(environment: string): Promise<string[]> {
    return (await this.store.auditLog(environment)).map(
      e =>
        `${e.seq} ${e.action} ${e.actor.id} ${e.reason} ${JSON.stringify(e.before)} -> ${JSON.stringify(e.after)}`,
    )
  }

  async checkPattern(pattern: string): Promise<string[]> {
    return checkPattern(pattern)
  }
}
Harness({ host: testId('benchdog-observe-config') as Selector })(
  ObserveConfigHarness as abstract new (
    env: EnvConfig,
    parentScope?: readonly Selector[],
  ) => unknown,
  undefined as never,
)

describe('MemoryObserveConfigStore', () => {
  it('starts with no rules and no events file', async () => {
    await ObserveConfigHarness.create()
      .load('production')
      .should.eql({ rules: {}, events: null, experiments: [] })
  })

  it('keeps the rules and the events file of each environment, with an audit entry', async () => {
    const config = ObserveConfigHarness.create()
    const rules = { redact: [{ id: 'k', keys: ['password'], action: 'drop' as const }] }
    const events = { events: { 'page.opened': {} } }
    await config.write('production', { kind: 'rules', rules }).should.equal('1 observe.rules')
    await config
      .write('production', { kind: 'events', events }, 'v2')
      .should.equal('2 observe.events')
    await config.load('production').should.eql({ rules, events, experiments: [] })
    await config.load('development').should.eql({ rules: {}, events: null, experiments: [] })
    await config
      .audit('production')
      .should.eql([
        `1 observe.rules alice test {} -> ${JSON.stringify(rules)}`,
        `2 observe.events alice v2 null -> ${JSON.stringify(events)}`,
      ])
  })
})

describe('checkPattern (OBSERVE.md section 4.4)', () => {
  const config = ObserveConfigHarness.create()

  it('accepts the portable subset', async () => {
    await config.checkPattern('ORD-[0-9]{6}').should.eql([])
    await config.checkPattern('ID\\([0-9]+\\)').should.eql([])
    await config.checkPattern('(?:ab|cd)+?[^,\\n\\-]*x').should.eql([])
  })

  it('refuses each thing outside the subset, with what to do', async () => {
    await config.checkPattern('a.b').should.eql(['Do not use ".". Use a class such as [^\\n].'])
    await config.checkPattern('^ab$').should.eql(['Do not use the anchors ^ and $.'])
    await config
      .checkPattern('\\d+')
      .should.eql(['Do not use \\d. Use an explicit class such as [0-9].'])
    await config.checkPattern('(?<n>a)').should.eql(['Use only the groups (...) and (?:...).'])
    await config.checkPattern('a\\-b').should.eql(['Use \\- only in a class.'])
    await config.checkPattern('a*').should.eql(['The pattern must not match the empty text.'])
    await config.checkPattern('(a').should.eql(['The pattern is not a valid regular expression.'])
    await config.checkPattern('').should.eql(['The pattern must not match the empty text.'])
  })
})
