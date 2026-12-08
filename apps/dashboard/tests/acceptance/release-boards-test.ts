import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { click, currentURL, fillIn, select, visit } from '@ember/test-helpers'

import type SessionService from 'benchdog-dashboard/services/session'

import { auditA11y, setupBackend } from '../helpers.ts'
import type { Backend } from '../helpers.ts'
import { ListInspectorHarness } from '../harnesses/inspector.ts'
import { WorkspaceHarness } from '../harnesses/workspace.ts'

const inspector = () => new ListInspectorHarness()
const page = () => new WorkspaceHarness()

/** A change by eve that waits for a second person in the regulated environment. */
async function pending(backend: Backend, key: string, gates: object, reason = 'Staging is clean') {
  await backend.approvals.create({
    id: `approval-${key}`,
    environment: 'regulated',
    state: 'pending',
    requestedBy: 'eve',
    requestedAt: new Date().toISOString(),
    reason,
    decidedBy: null,
    change: { kind: 'putFlag', flag: { key, gates } },
  })
}

/** Opens the regulated (protected) environment as amy, an approver there. */
async function asApprover(context: { owner: { lookup(name: string): unknown } }, backend: Backend) {
  await visit('/')
  await select('[data-test-environment]', 'regulated')
  backend.user = { id: 'amy' }
  await (context.owner.lookup('service:session') as SessionService).load()
}

// The console workspace PRD (2026-12-07), WI-10: the RELEASE pages to their boards.
module('Acceptance | release boards', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  test('Flags: the rollout bar, the pending badge, Changed and Tags (A1-Flags)', async function (assert) {
    await backend().seed('regulated', {
      key: 'new-checkout',
      owner: 'Payments Team',
      tags: ['client'],
      gates: { percentageOfActors: 25 },
    })
    await backend().seed('regulated', { key: 'dark-mode', gates: { boolean: true } })
    await pending(backend(), 'new-checkout', { percentageOfActors: 50 })
    await asApprover(this, backend())
    await visit('/')

    await page()
      .columns()
      .should.eql([
        'Flag',
        'State',
        'Rollout',
        'Owner',
        'Last used',
        'Changed',
        'Tags',
        'Inspector',
      ])
    await page()
      .cells('flag', 'new-checkout')
      .should.eql([
        'new-checkout',
        '25% of actors 1 pending',
        '',
        'Payments Team',
        'never',
        'now',
        'client',
        'Show',
      ])
    assert
      .dom('[data-test-flag="new-checkout"] [data-test-rollout-bar]')
      .hasAttribute('aria-label', 'on 25%, off 75%')
    assert.dom('[data-test-flag="dark-mode"] [data-test-pending]').doesNotExist()
    await auditA11y(assert)
  })

  test('Flags: the inspector has tabs, the pending change with Approve, Serving now and the rules', async function (assert) {
    await backend().seed('regulated', {
      key: 'new-checkout',
      gates: { percentageOfActors: 25 },
      rules: [{ id: 'staff', expression: { Segment: 'staff' }, serve: { variation: 'on' } }],
    })
    await pending(backend(), 'new-checkout', { percentageOfActors: 50 })
    await asApprover(this, backend())
    await visit('/?sel=new-checkout')

    await inspector().badge().should.equal('1 rule · 25% of actors')
    await inspector().tabs().should.eql(['[Overview]', 'Targeting', 'History · 1'])
    await inspector().textOf('pending-change').should.contain('Save the flag new-checkout')
    await inspector().textOf('pending-change').should.contain('“Staging is clean”')
    await inspector().textOf('serving-now').should.equal('on 25% off 75%')
    await inspector().textOf('short-rules').should.equal('if the actor is in staff → on')
    await auditA11y(assert)

    await inspector().selectTab('Targeting')
    assert.strictEqual(currentURL(), '/?sel=new-checkout&tab=targeting')
    await inspector().textOf('targeting').should.contain('staff')
    await inspector().selectTab('Overview')

    await fillIn('[data-test-pending-reason]', 'Looks good')
    await inspector().clickInPane('Approve')
    await inspector().textOf('pending-change').should.equal('')
    await inspector().textOf('serving-now').should.equal('on 50% off 50%')

    await inspector().selectTab('History · 2')
    assert.strictEqual(currentURL(), '/?sel=new-checkout&tab=history')
    await inspector().textOf('flag-history').should.contain('amy')
  })

  test('Flags: a person who cannot approve sees who must decide, and a link to the diff', async function (assert) {
    backend().user = { id: 'eve' }
    await backend().seed('regulated', { key: 'a' })
    await pending(backend(), 'a', { boolean: true })
    await visit('/')
    await select('[data-test-environment]', 'regulated')
    await visit('/?sel=a')
    await inspector()
      .textOf('pending-change')
      .should.contain('Another person must decide your request.')
    assert.dom('[data-test-pending-reason]').doesNotExist()
    await inspector().clickInPane('Review the diff')
    assert.strictEqual(currentURL(), '/approvals?sel=approval-a')
  })
})
