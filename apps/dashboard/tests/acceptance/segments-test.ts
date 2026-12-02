import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { click, currentURL, fillIn, findAll, visit } from '@ember/test-helpers'

import { setupBackend } from '../helpers.ts'

const EDITOR = '[data-test-segment-editor]'
const at = (path: string, control: string) => `${EDITOR} [data-test-node="${path}"] ${control}`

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
    assert.dom('[data-test-save-segment]').doesNotExist()
    assert.dom('[data-test-delete-segment]').doesNotExist()
  })
})
