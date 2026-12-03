import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

import { setupBackend } from '../helpers.ts'
import type { Backend } from '../helpers.ts'
import { DashboardPageHarness } from '../harnesses/observe.ts'

/** What the test backend stored, as a harness. No method uses the DOM. */
class StoredHarness extends ComponentHarness {
  static of(backend: Backend): StoredHarness {
    const harness = new StoredHarness({ driver: 'none' })
    harness.backend = backend
    return harness
  }

  backend!: Backend

  /** Each audit entry of the Observe config as `<action> <reason>`. */
  async audit(): Promise<string[]> {
    return (await this.backend.observeConfig.auditLog('development')).map(
      e => `${e.action} ${e.reason}`,
    )
  }

  /** `64 hex` when the stored salt is one that the server made. */
  async saltShape(): Promise<string> {
    const { salt = '' } = (await this.backend.observeConfig.load('development')).rules
    return /^[0-9a-f]{64}$/.test(salt) ? '64 hex' : salt
  }
}
Harness({ host: testId('observe-stored') as Selector })(
  StoredHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

const now = () => `${BigInt(Date.now() - 3_600_000) * 1_000_000n}`
const page = () => new DashboardPageHarness(ember())
const resource = {
  attributes: [{ key: 'deployment.environment.name', value: { stringValue: 'development' } }],
}

module('Acceptance | Observe', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  test('the events page counts the events and the rejects of the last 7 days', async function () {
    backend().observe.ingestLogs({
      resourceLogs: [
        {
          resource,
          scopeLogs: [
            {
              logRecords: [
                { timeUnixNano: now(), eventName: 'checkout.completed' },
                { timeUnixNano: now(), eventName: 'checkout.completed' },
                { timeUnixNano: now(), eventName: 'cart.viewed' },
                {
                  timeUnixNano: now(),
                  eventName: 'checkout.completed',
                  attributes: [
                    { key: 'benchdog.reject', value: { stringValue: 'REQUIRED /total' } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })
    await backend().observeConfig.write(
      'development',
      { kind: 'events', events: { events: { 'checkout.completed': {}, 'page.opened': {} } } },
      { actor: { id: 'seed' }, source: 'code', reason: 'seed' },
    )
    await visit('/events')

    await page().heading().should.equal('Events')
    await page()
      .events()
      .events()
      .should.eql([
        'cart.viewed 1 Not in the file',
        'checkout.completed 2 In the file',
        'page.opened 0 In the file',
      ])
    await page().events().rejects().should.eql(['checkout.completed REQUIRED /total 1'])
  })

  test('says so when the backend has no Observe routes', async function () {
    backend().noObserve = true
    await visit('/events')
    await page().hasText('no-observe').should.be.true()
  })

  test('uploads the events file, and checks it first', async function () {
    await visit('/events/schema')
    await page().fill('benchdog.events.json', '{"events": [1]}')
    await page().submit('Save the events file')
    await page()
      .fieldErrors()
      .should.eql([
        'Paste the JSON of benchdog.events.json: an object with an "events" object.',
        'Say why you change the events. It goes in the audit log.',
      ])

    await page().fill('benchdog.events.json', '{"events": {"page.opened": {}}}')
    await page().fill('Reason', 'First events')
    await page().submit('Save the events file')
    await page().heading().should.equal('Events')
    await page().events().events().should.eql(['page.opened 0 In the file'])
    await StoredHarness.of(backend()).audit().should.eql(['observe.events First events'])
  })

  test('edits the redaction rules as rows, and saves them with a salt from the server', async function () {
    await visit('/settings/privacy')
    const rules = page().rules()
    await rules.rules().should.eql([])

    await rules.add()
    await rules.set(1, { id: 'secrets', kind: 'keys', value: 'password, token', action: 'drop' })
    await rules.add()
    await rules.set(2, { id: 'people', kind: 'detect', value: 'email', action: 'hash' })
    await rules
      .rules()
      .should.eql(['secrets keys password, token drop', 'people detect email hash'])

    await page().fill('Replay unmask list', '[data-test-price]')
    await page().fill('Reason', 'Hide the secrets')
    await page().submit('Save the rules')
    await page().hasText('saved').should.be.true()

    await StoredHarness.of(backend()).saltShape().should.equal('64 hex')
    await rules
      .rules()
      .should.eql(['secrets keys password, token drop', 'people detect email hash'])
  })

  test('checks the rows, the salt and the custom patterns before a save', async function () {
    await visit('/settings/privacy')
    const rules = page().rules()
    await rules.add()
    await rules.set(1, { id: 'orders', kind: 'pattern', value: '^ORD.[0-9]+', action: 'mask' })
    await rules.add()
    await rules.set(2, { id: 'orders', kind: 'detect', value: 'emails', action: 'mask' })
    await page().fill('Salt', 'short')
    await page().submit('Save the rules')
    await page()
      .fieldErrors()
      .should.eql([
        'Give each rule its own id.',
        'Rule orders: Do not use the anchors ^ and $.',
        'Rule orders: Do not use ".". Use a class such as [^\\n].',
        'Rule orders: use only the detectors email, jwt, api_key, card, ipv6, ipv4, phone.',
        'Use 32 characters or more, or leave it empty and the server makes one.',
        'Say why you change the rules. It goes in the audit log.',
      ])

    await rules.remove(2)
    await rules.rules().should.eql(['orders pattern ^ORD.[0-9]+ mask'])
  })
})
