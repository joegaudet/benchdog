import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import {
  click,
  currentRouteName,
  currentURL,
  fillIn,
  select,
  triggerKeyEvent,
  visit,
} from '@ember/test-helpers'

import type SessionService from 'benchdog-dashboard/services/session'

import { auditA11y, field, setupBackend } from '../helpers.ts'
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

  test('Approvals: a table, the chips, and a diff in the inspector (A-R5-Approvals)', async function (assert) {
    await backend().seed('regulated', { key: 'new-checkout', gates: { percentageOfActors: 25 } })
    await pending(backend(), 'new-checkout', { percentageOfActors: 50 })
    await backend().approvals.create({
      id: 'approval-segment',
      environment: 'regulated',
      state: 'pending',
      requestedBy: 'amy',
      requestedAt: new Date(Date.now() + 1).toISOString(),
      reason: 'UK beta',
      decidedBy: null,
      change: {
        kind: 'putSegment',
        name: 'beta',
        expression: { Equal: [{ Property: 'beta' }, true] },
      },
    })
    await asApprover(this, backend())
    await visit('/approvals')

    await page().columns().should.eql(['Change', 'Kind', 'Asked by', 'Reason', 'Waiting'])
    await page()
      .cells('approval', 'approval-new-checkout')
      .should.eql(['Save the flag new-checkout', 'Flag', 'eve', 'Staging is clean', 'now'])
    await page().chips().should.eql(['[Pending · 2]', 'Mine · 1'])
    await page().keyHints().should.equal('J K move · Esc close inspector')

    await inspector().badge().should.equal('Pending')
    await inspector().tabs().should.eql(['[Diff]', 'Flag'])
    await inspector()
      .textOf('approval-diff')
      .should.equal(
        '{ "key": "new-checkout", "gates": { - "percentageOfActors": 25 + "percentageOfActors": 50 } }',
      )
    await auditA11y(assert)

    await inspector().selectTab('Flag')
    await inspector().textOf('approval-change').should.contain('"percentageOfActors": 50')

    await page().chip('Mine · 1')
    assert.dom('[data-test-approval]').exists({ count: 1 })
    await page()
      .cells('approval', 'approval-segment')
      .should.eql(['Save the segment beta', 'Segment', 'amy', 'UK beta', 'now'])
    await visit('/approvals?sel=approval-segment')
    await inspector().tabs().should.eql(['[Diff]', 'Segment'])
    await inspector().textOf('approval-own').should.equal('You cannot approve your own change.')
  })

  test('Segments: the pane fits, and the list has search, Kind and tabs (A-R3-Segments)', async function (assert) {
    await backend().seedSegment('development', 'beta-testers', {
      All: [
        { Equal: [{ Property: 'beta' }, true] },
        { Equal: [{ Property: 'country' }, 'a-long-country-name-for-the-row'] },
      ],
    })
    await backend().seedSegment('development', 'partners', {
      Any: [{ Equal: [{ Property: 'flipper_id' }, 'org:2'] }],
    })
    await visit('/segments')
    await page().columns().should.eql(['Segment', 'Kind', 'Matches', 'Used by'])
    await page()
      .cells('segment-row', 'partners')
      .should.eql(['partners', 'Actor list', '1 actor', 'Not used'])

    await page().type('beta')
    assert.dom('[data-test-segment-row]').exists({ count: 1 })
    assert.strictEqual(currentURL(), '/segments?q=beta')

    await click('[data-test-edit-segment="beta-testers"]')
    await inspector().title().should.equal('beta-testers')
    await inspector().tabs().should.eql(['[Edit]', 'History · 1'])
    await inspector().overflows().should.eql([])
    await auditA11y(assert)

    await inspector().selectTab('History · 1')
    await inspector().textOf('segment-history').should.contain('seed')
  })

  test('Audience: one table at a time, behind tabs (A-R4-Audience)', async function (assert) {
    backend().groups.staff = () => false
    backend().audience.groups = [{ key: 'staff', description: 'People who work here.' }]
    backend().audience.actorTypes = [{ type: 'user', label: 'A person' }]
    await backend().seedSegment('development', 'partners', {
      Any: [{ Equal: [{ Property: 'flipper_id' }, 'org:2'] }],
    })
    await visit('/audience')
    await page().pageTabs().should.eql(['[Groups · 1]', 'Actor lists · 1', 'Actor types · 1'])
    assert.dom('[data-test-group-row="staff"]').exists()
    assert.dom('[data-test-list-row]').doesNotExist()
    await page().toolbarActions().should.eql([])
    await auditA11y(assert)

    await page().pageTab('Actor lists · 1')
    assert.strictEqual(currentURL(), '/audience?view=lists')
    assert.dom('[data-test-group-row]').doesNotExist()
    assert.dom('[data-test-list-row="partners"]').exists()
    await page().toolbarActions().should.eql(['New actor list'])

    await page().pageTab('Actor types · 1')
    assert.dom('[data-test-actor-type="user"]').exists()
    assert.dom('[data-test-list-row]').doesNotExist()
  })

  test('New flag: Cancel, the close icon, ⌘↵, the help box and a multi-line reason (A-R2-NewFlag)', async function (assert) {
    await backend().seed('development', { key: 'dark-mode' })
    await visit('/new')
    await inspector().title().should.equal('New flag')
    await inspector().headerControls().should.eql(['Close the inspector'])
    assert.dom(field('reason', 'textarea')).exists('the reason has more than one line')
    await inspector().textOf('new-flag-next').should.contain('The new flag opens on its page.')
    await auditA11y(assert)

    await inspector().clickInPane('Cancel')
    assert.strictEqual(currentURL(), '/')

    await visit('/new')
    await fillIn(field('key'), 'one-click-reorder')
    await fillIn(field('reason', 'textarea'), 'Reorder from the order history page.')
    await triggerKeyEvent(field('reason', 'textarea'), 'keydown', 'Enter', { metaKey: true })
    assert.strictEqual(currentRouteName(), 'flag')
    assert.strictEqual(currentURL(), '/flags/one-click-reorder')
  })
})
