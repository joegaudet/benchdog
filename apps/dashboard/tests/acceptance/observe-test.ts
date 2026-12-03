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

  async rules() {
    return (await this.backend.observeConfig.load('development')).rules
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

  test('saves the consent settings, and keeps the other rules', async function () {
    await backend().observeConfig.write(
      'development',
      { kind: 'rules', rules: { unmask: ['#total'] } },
      { actor: { id: 'seed' }, source: 'code', reason: 'seed' },
    )
    await visit('/settings/consent')
    await page().select('Mode', 'opt-out')
    await page().fill('Privacy policy URL', 'not a url')
    await page().submit('Save the consent settings')
    await page()
      .fieldErrors()
      .should.eql([
        'Type a version, for example 2026-12. A new version asks each user again.',
        'Type a full URL, for example https://shop.example/privacy.',
        'Say why you change the consent settings. It goes in the audit log.',
      ])
    await page().fill('Version', '2026-12')
    await page().fill('Privacy policy URL', 'https://shop.example/privacy')
    await page().fill('Reason', 'CCPA for the US site')
    await page().submit('Save the consent settings')
    await page().requestError().should.equal('')
    await page().hasText('saved').should.be.true()
    await StoredHarness.of(backend())
      .rules()
      .should.eql({
        unmask: ['#total'],
        consent: { mode: 'opt-out', version: '2026-12', policyUrl: 'https://shop.example/privacy' },
      })
  })

  test('exports and deletes the data of one person', async function () {
    backend().observe.ingestLogs({
      resourceLogs: [
        {
          resource,
          scopeLogs: [
            {
              logRecords: [
                {
                  timeUnixNano: now(),
                  eventName: 'signup.completed',
                  attributes: [{ key: 'user.id', value: { stringValue: 'user:7' } }],
                },
              ],
            },
          ],
        },
      ],
    })
    await visit('/settings/subjects')
    await page().fill('Person to export', 'user:7')
    await page().submit('Export')
    await page()
      .textOf('export-summary')
      .should.equal('user:7: 1 events, 0 consent choices, 0 aliases')

    await page().fill('Person to delete', 'user:7')
    await page().submit('Delete the data')
    await page()
      .fieldErrors()
      .should.eql(['Say why you delete this data, for example the request number.'])
    await page().fill('Reason', 'Request 12')
    await page().submit('Delete the data')
    await page().textOf('deleted').should.equal('The data of user:7 is deleted.')
    await StoredHarness.of(backend()).audit().should.eql(['observe.subject.delete Request 12'])
  })

  test('creates an experiment with the metric builder, and shows its results', async function () {
    await backend().seed('development', {
      key: 'checkout-button',
      type: 'string',
      enabled: true,
      offVariation: 'control',
      onVariation: 'control',
      variations: [
        { key: 'control', value: 'gray' },
        { key: 'blue', value: 'blue' },
      ],
    })
    const exposed = (unit: string, variant: string) => ({
      timeUnixNano: now(),
      eventName: 'feature_flag.evaluation',
      attributes: [
        { key: 'user.id', value: { stringValue: unit } },
        { key: 'feature_flag.key', value: { stringValue: 'checkout-button' } },
        { key: 'feature_flag.result.variant', value: { stringValue: variant } },
      ],
    })
    backend().observe.ingestLogs({
      resourceLogs: [
        {
          resource,
          scopeLogs: [
            {
              logRecords: ['u1', 'u2', 'u3']
                .map(u => exposed(u, 'control'))
                .concat(['u4', 'u5'].map(u => exposed(u, 'blue'))),
            },
          ],
        },
      ],
    })

    await visit('/experiments/new')
    await page().fill('Key', 'blue-button')
    await page().fill('Flag', 'checkout-button')
    await page().fill('Control variation', 'control')
    await page().fill('Treatment variations', 'blue')
    await page().fill('Minimum effect', '0.02')
    const metrics = page().metrics()
    await metrics.set(1, { id: 'checkout', event: 'checkout.completed' })
    await metrics.addGuardrail()
    await metrics.set(2, { id: 'errors', event: '', aggregate: 'count' })
    await page().fill('Reason', 'Test the blue button')
    await page().submit('Create experiment')
    await page().fieldErrors().should.eql(['Metric errors: type the event name.'])

    await metrics.set(2, { event: 'error.shown' })
    // A draft has no start, so the results use the last 30 days, with the exposures above.
    await page().check('Start now', false)
    await page().submit('Create experiment')
    await page().heading().should.equal('blue-button')
    await page().results().units().should.equal('Units: blue: 2, control: 3')
    await page()
      .results()
      .rows()
      .should.eql([
        'Primary checkout blue 0.00 0.00 0.00 0.00 to 0.00 1.000 No clear effect',
        'Guardrail errors blue 0.00 0.00 0.00 0.00 to 0.00 1.000 No clear effect',
      ])
  })
})
