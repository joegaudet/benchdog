import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { currentURL, visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import type { Experiment } from '@benchdog-ts/core'

import { auditA11y, setupBackend } from '../helpers.ts'
import type { Backend } from '../helpers.ts'
import { DashboardPageHarness } from '../harnesses/observe.ts'
import { ListInspectorHarness } from '../harnesses/inspector.ts'

const page = () => new DashboardPageHarness(ember())
const inspector = () => new ListInspectorHarness()

const now = () => `${BigInt(Date.now() - 3_600_000) * 1_000_000n}`
const resource = {
  attributes: [{ key: 'deployment.environment.name', value: { stringValue: 'development' } }],
}
const seedBy = { actor: { id: 'seed' }, source: 'code' as const, reason: 'seed' }

/** Two events and one reject of checkout.completed, and an events file with checkout.completed. */
async function seedEvents(backend: Backend) {
  backend.observe.ingestLogs({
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
                attributes: [{ key: 'benchdog.reject', value: { stringValue: 'REQUIRED /total' } }],
              },
            ],
          },
        ],
      },
    ],
  })
  await backend.observeConfig.write(
    'development',
    {
      kind: 'events',
      events: {
        events: {
          'checkout.completed': {
            description: 'A checkout ends',
            type: 'object',
            required: ['total'],
            properties: { total: { type: 'number' } },
          },
        },
      },
    },
    seedBy,
  )
}

const metric = (id: string, event: string) =>
  ({ id, event, aggregate: 'count', windowDays: 7, direction: 'increase' }) as const

/** Two experiments: blue-button (running) and green-button (draft). */
async function seedExperiments(backend: Backend) {
  const experiment = (key: string, status: Experiment['status']): Experiment => ({
    key,
    flag: 'checkout-button',
    control: 'control',
    treatments: ['blue'],
    primary: metric('checkout', 'checkout.completed'),
    guardrails: [],
    minimumEffect: 0.02,
    status,
  })
  for (const e of [experiment('blue-button', 'running'), experiment('green-button', 'draft')]) {
    await backend.observeConfig.write('development', { kind: 'experiment', experiment: e }, seedBy)
  }
}

// The console workspace PRD (2026-12-07), WI-3: the PRODUCT pages in the inspector.
module('Acceptance | console workspace | product', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  test('Events: a click on an event shows its counts, its schema and its rejects', async function (assert) {
    await seedEvents(backend())
    await visit('/events')
    await inspector().isOpen().should.be.false()
    await page().hasText('upload-events').should.be.true()

    await page().events().select('checkout.completed')
    await inspector().isOpen().should.be.true()
    await inspector().label().should.equal('Event')
    await inspector().title().should.equal('checkout.completed')
    assert.strictEqual(currentURL(), '/events?sel=checkout.completed')
    await inspector()
      .textOf('event-facts')
      .should.equal('Count2 SchemaIn the file DescriptionA checkout ends Requiredtotal')
    await inspector().textOf('event-schema').should.contain('total')
    await inspector().textOf('event-rejects').should.equal('REQUIRED /total 1')
    await auditA11y(assert)

    await visit('/events?sel=cart.viewed')
    await inspector().title().should.equal('cart.viewed')
    await inspector().textOf('event-facts').should.equal('Count1 SchemaNot in the file')
    await inspector().textOf('event-rejects').should.equal('No rejected events.')

    await inspector().press('Escape')
    assert.strictEqual(currentURL(), '/events')
  })

  test('Experiments: a click on an experiment shows its results, and the open link goes to its page', async function (assert) {
    await seedExperiments(backend())
    await visit('/experiments')
    await inspector().isOpen().should.be.false()

    await page().experiments().select('blue-button')
    await inspector().label().should.equal('Experiment')
    await inspector().title().should.equal('blue-button')
    assert.strictEqual(currentURL(), '/experiments?sel=blue-button')
    await inspector()
      .textOf('experiment-facts')
      .should.equal(
        'Statusrunning Flagcheckout-button Controlcontrol Treatmentsblue Primary metriccheckout',
      )
    await page().results().units().should.equal('Units: blue: 0, control: 0')
    await auditA11y(assert)

    await visit('/experiments?sel=green-button')
    await inspector().title().should.equal('green-button')
    await inspector().clickInPane('Open the experiment page')
    assert.strictEqual(currentURL(), '/experiments/green-button')
    await page().heading().should.equal('green-button')
  })

  test('FR-6: New experiment shows its form in the inspector beside the list', async function (assert) {
    await seedExperiments(backend())
    await visit('/experiments')
    await page().follow('New experiment')
    assert.strictEqual(currentURL(), '/experiments/new')
    await inspector().isOpen().should.be.true()
    await inspector().title().should.equal('New experiment')
    await inspector().listShows().should.be.true()
    await page()
      .experiments()
      .rows()
      .should.eql([
        'blue-button checkout-button checkout running',
        'green-button checkout-button checkout draft',
      ])
    await auditA11y(assert)

    await inspector().press('Escape')
    assert.strictEqual(currentURL(), '/experiments')

    await visit('/experiments/new')
    await page().experiments().select('green-button')
    assert.strictEqual(currentURL(), '/experiments?sel=green-button')
    await inspector().title().should.equal('green-button')
  })
})
