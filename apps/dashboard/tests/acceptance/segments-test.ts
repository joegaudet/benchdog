import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { click, currentURL, fillIn, find, findAll, visit } from '@ember/test-helpers'

import { addActor, auditA11y, setupBackend } from '../helpers.ts'

const EDITOR = '[data-test-segment-editor]'
const at = (path: string, control: string) => `${EDITOR} [data-test-node="${path}"] ${control}`
const KIND = (kind: 'conditions' | 'list') =>
  `[data-test-segment-kind] [data-test-option="${kind}"]`
const ACTORS = '[data-test-segment-actors]'
const tokens = () =>
  findAll(`${ACTORS} [data-test-token]`).map(t => t.getAttribute('data-test-token'))
const id = (value: string) => ({ Equal: [{ Property: 'flipper_id' }, value] })
const PARTNERS = { Any: [id('org:2'), id('org:4')] }

module('Acceptance | segments', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  hooks.beforeEach(async function () {
    await backend().seedSegment('development', 'beta', { Equal: [{ Property: 'beta' }, true] })
    await backend().seedSegment('development', 'big', {
      All: [
        { Equal: [{ Property: 'plan' }, 'pro'] },
        { GreaterThanOrEqualTo: [{ Property: 'seats' }, 10] },
      ],
    })
    await backend().seed('development', {
      key: 'new-checkout',
      rules: [{ id: 'beta', expression: { Segment: 'beta' }, serve: { variation: 'on' } }],
    })
  })

  test('lists the segments, with what each matches and the flags that use it', async function (assert) {
    await visit('/')
    await click('[data-test-nav-segments]')
    assert.strictEqual(currentURL(), '/segments')
    assert.deepEqual(
      findAll('[data-test-segment-row]').map(row => [
        row.getAttribute('data-test-segment-row'),
        row.querySelector('[data-test-segment-summary]')!.textContent!.trim(),
        row.querySelector('[data-test-used-by]')!.textContent!.trim(),
      ]),
      [
        ['beta', 'beta = true', 'new-checkout'],
        ['big', 'plan = "pro" and seats ≥ 10', 'Not used'],
      ],
    )
  })

  test('creates a segment with an audit entry', async function (assert) {
    await visit('/segments')
    await click('[data-test-new-segment]')
    await fillIn('[data-test-segment-name-input]', 'pro-users')
    await fillIn(at('root.0', '[data-test-property]'), 'plan')
    await fillIn(at('root.0', '[data-test-value]'), 'pro')
    await fillIn('[data-test-segment-reason]', 'Pro users')
    await click('[data-test-save-segment]')

    assert.dom('[data-test-notice]').hasText('Saved the segment pro-users.')
    assert.dom('[data-test-segment-row="pro-users"]').exists()
    assert.deepEqual((await backend().store.load('development')).segments!['pro-users'], {
      All: [{ Equal: [{ Property: 'plan' }, 'pro'] }],
    })
    const entry = (await backend().store.auditLog('development')).at(-1)!
    assert.deepEqual(
      [entry.action, entry.source, entry.reason],
      ['segment.create', 'dashboard', 'Pro users'],
    )
  })

  test('refuses a bad or a used name, and an empty group', async function (assert) {
    await visit('/segments')
    await click('[data-test-new-segment]')
    await fillIn('[data-test-segment-name-input]', 'beta')
    await click(at('root.0', '[data-test-remove]'))
    await fillIn('[data-test-segment-reason]', 'x')
    await click('[data-test-save-segment]')
    assert.dom('[data-test-problems]').includesText('A segment named beta exists.')
    assert.dom('[data-test-problems]').includesText('A group needs at least one condition.')

    await fillIn('[data-test-segment-name-input]', 'Big Teams')
    await click('[data-test-save-segment]')
    assert.dom('[data-test-problems]').includesText('Use lowercase letters')
    assert.strictEqual((await backend().store.auditLog('development')).length, 3)
  })

  test('edits a segment', async function (assert) {
    await visit('/segments')
    await click('[data-test-edit-segment="big"]')
    assert.dom('[data-test-segment-name-input]').doesNotExist()
    await fillIn(at('root.1', '[data-test-value]'), '25')
    await fillIn('[data-test-segment-reason]', 'Bigger teams')
    await click('[data-test-save-segment]')
    assert.deepEqual((await backend().store.load('development')).segments!.big, {
      All: [
        { Equal: [{ Property: 'plan' }, 'pro'] },
        { GreaterThanOrEqualTo: [{ Property: 'seats' }, 25] },
      ],
    })
    assert
      .dom('[data-test-segment-row="big"] [data-test-segment-summary]')
      .hasText('plan = "pro" and seats ≥ 25')
    const entry = (await backend().store.auditLog('development')).at(-1)!
    assert.deepEqual([entry.action, entry.reason], ['segment.update', 'Bigger teams'])
  })

  test('deletes a segment, with a reason', async function (assert) {
    await visit('/segments')
    await click('[data-test-edit-segment="big"]')
    await click('[data-test-delete-segment]')
    assert.dom('[data-test-problems]').includesText('Say why')
    await fillIn('[data-test-segment-reason]', 'Not needed')
    await click('[data-test-delete-segment]')
    assert.dom('[data-test-notice]').hasText('Deleted the segment big.')
    assert.dom('[data-test-segment-row="big"]').doesNotExist()
    assert.notOk('big' in (await backend().store.load('development')).segments!)
    const entry = (await backend().store.auditLog('development')).at(-1)!
    assert.deepEqual([entry.action, entry.reason], ['segment.delete', 'Not needed'])
  })

  test('says which flags use a segment when the API refuses to delete it', async function (assert) {
    await visit('/segments')
    await click('[data-test-edit-segment="beta"]')
    await fillIn('[data-test-segment-reason]', 'Clean up')
    await click('[data-test-delete-segment]')
    assert.dom('[data-test-error]').includesText('in use')
    assert.dom('[data-test-error]').includesText('new-checkout')
    assert.dom('[data-test-error] a[href$="/flags/new-checkout"]').exists()
    assert.ok('beta' in (await backend().store.load('development')).segments!)
  })

  test('a viewer can read the segments but not change them', async function (assert) {
    backend().user = { id: 'val' }
    await visit('/segments')
    assert.dom('[data-test-new-segment]').doesNotExist()
    await click('[data-test-edit-segment="big"]')
    assert.dom(at('root.0', '[data-test-property]')).matchesSelector(':disabled')
    assert
      .dom('[data-test-segment-kind] [data-test-option="list"]')
      .matchesSelector(':disabled', 'the fieldset disables the toggle')
    assert.dom('[data-test-kind-reason]').doesNotExist('a viewer cannot follow the reason')
    assert.dom('[data-test-save-segment]').doesNotExist()
    assert.dom('[data-test-delete-segment]').doesNotExist()
  })

  test('shows an actor list as a count of actors', async function (assert) {
    await backend().seedSegment('development', 'partners', PARTNERS)
    await backend().seedSegment('development', 'solo', { Any: [id('user:1')] })
    await visit('/segments')
    assert.dom('[data-test-segment-row="partners"] [data-test-segment-summary]').hasText('2 actors')
    assert.dom('[data-test-segment-row="solo"] [data-test-segment-summary]').hasText('1 actor')
    assert.dom('[data-test-segment-row="beta"] [data-test-segment-summary]').hasText('beta = true')
  })

  test('makes an actor list, and saves it as an expression on flipper_id', async function (assert) {
    await visit('/segments')
    await click('[data-test-new-segment]')
    assert.dom(KIND('conditions')).hasAria('pressed', 'true')
    await click(KIND('list'))
    assert.dom(KIND('list')).hasAria('pressed', 'true')
    assert.dom(at('root', '')).doesNotExist('the builder is not shown')
    await fillIn('[data-test-segment-name-input]', 'partners')
    await addActor('org:2', `${ACTORS} input`)
    await addActor('org:4', `${ACTORS} input`)
    await fillIn('[data-test-segment-reason]', 'Design partners')
    await click('[data-test-save-segment]')

    assert.dom('[data-test-notice]').hasText('Saved the segment partners.')
    assert.deepEqual((await backend().store.load('development')).segments!.partners, PARTNERS)
    assert.dom('[data-test-segment-row="partners"] [data-test-segment-summary]').hasText('2 actors')
  })

  test('refuses an actor list with no actors, and says why', async function (assert) {
    await visit('/segments')
    await click('[data-test-new-segment]')
    await click(KIND('list'))
    await fillIn('[data-test-segment-name-input]', 'partners')
    await fillIn('[data-test-segment-reason]', 'x')
    await click('[data-test-save-segment]')
    assert.dom('[data-test-problems]').hasText('An actor list needs at least one actor.')
    assert.notOk('partners' in (await backend().store.load('development')).segments!)
  })

  test('opens an actor list as a list, and edits it', async function (assert) {
    await backend().seedSegment('development', 'partners', PARTNERS)
    await visit('/segments')
    await click('[data-test-edit-segment="partners"]')
    assert.dom(KIND('list')).hasAria('pressed', 'true')
    assert.deepEqual(tokens(), ['org:2', 'org:4'])
    assert.dom(`${ACTORS} input`).doesNotHaveAttribute('role', 'no lookup: ids only')

    await click(`${ACTORS} [data-test-token="org:2"] button`)
    await addActor('user:9', `${ACTORS} input`)
    await fillIn('[data-test-segment-reason]', 'Swap one')
    await click('[data-test-save-segment]')
    assert.deepEqual((await backend().store.load('development')).segments!.partners, {
      Any: [id('org:4'), id('user:9')],
    })
    await auditA11y(assert)
  })

  test('keeps the expression after a change from the list to conditions', async function (assert) {
    await backend().seedSegment('development', 'partners', PARTNERS)
    await visit('/segments')
    await click('[data-test-edit-segment="partners"]')
    await click(KIND('conditions'))
    assert.dom(KIND('conditions')).hasAria('pressed', 'true')
    assert.dom(at('root', '[data-test-match] [data-test-option="Any"]')).hasAria('pressed', 'true')
    assert.dom(at('root.0', '[data-test-property]')).hasValue('flipper_id')
    assert.dom(at('root.1', '[data-test-value]')).hasValue('org:4')
    assert
      .dom(KIND('list'))
      .doesNotHaveAria('disabled', 'the rows are a list, so the way back is open')

    await click(KIND('list'))
    assert.deepEqual(tokens(), ['org:2', 'org:4'])
  })

  test('does not offer the actor list for conditions that are not a list', async function (assert) {
    await visit('/segments')
    await click('[data-test-edit-segment="big"]')
    assert.dom(KIND('conditions')).hasAria('pressed', 'true')
    assert.dom(KIND('list')).hasAria('disabled', 'true')
    const reason = find(KIND('list'))!.getAttribute('aria-describedby')!
    assert.dom(`#${reason}`).hasText('To make an actor list, remove the conditions first.')

    await click(KIND('list'))
    assert.dom(KIND('conditions')).hasAria('pressed', 'true', 'a click changes nothing')
    assert.dom(at('root.0', '[data-test-property]')).hasValue('plan')
    await auditA11y(assert)

    await click(at('root', '[data-test-remove]'))
    assert.dom(KIND('list')).doesNotHaveAria('disabled', 'with no conditions, the list is open')
    assert.dom('[data-test-kind-reason]').doesNotExist()
  })

  test('shows the name of each actor when the backend has a lookup', async function (assert) {
    backend().audience.lookupActors = ({ ids }) =>
      [{ id: 'org:2', name: 'Birch Logistics' }].filter(a => !ids || ids.includes(a.id))
    await backend().seedSegment('development', 'partners', PARTNERS)
    await visit('/segments')
    await click('[data-test-edit-segment="partners"]')
    assert.dom(`${ACTORS} [data-test-token="org:2"]`).includesText('Birch Logistics')
    assert.dom(`${ACTORS} input`).hasAttribute('role', 'combobox')
  })

  test('an actor list works on a backend with no audience API', async function (assert) {
    backend().noAudience = true
    await backend().seedSegment('development', 'partners', PARTNERS)
    await visit('/segments')
    await click('[data-test-edit-segment="partners"]')
    assert.deepEqual(tokens(), ['org:2', 'org:4'])
    await addActor('org:6', `${ACTORS} input`)
    await fillIn('[data-test-segment-reason]', 'One more')
    await click('[data-test-save-segment]')
    assert.deepEqual((await backend().store.load('development')).segments!.partners, {
      Any: [id('org:2'), id('org:4'), id('org:6')],
    })
  })

  test('opens a new actor list from a link', async function (assert) {
    await visit('/segments?new=list')
    assert.dom(`${EDITOR} [data-test-segment-name-input]`).exists()
    assert.dom(KIND('list')).hasAria('pressed', 'true')

    // The link opens the form one time. The Segments link in the nav does not open it again.
    await click('[data-test-close-segment]')
    await click('[data-test-nav-audience]')
    await click('[data-test-nav-segments]')
    assert.dom(EDITOR).doesNotExist()
  })

  test('a viewer can read an actor list but not change it', async function (assert) {
    backend().user = { id: 'val' }
    await backend().seedSegment('development', 'partners', PARTNERS)
    await visit('/segments?new=list')
    assert.dom(EDITOR).doesNotExist('the link does not open a form for a viewer')
    await click('[data-test-edit-segment="partners"]')
    assert.deepEqual(tokens(), ['org:2', 'org:4'])
    assert.dom(`${ACTORS} input`).isDisabled()
    assert.dom(`${ACTORS} [data-test-token] button`).doesNotExist()
  })
})
