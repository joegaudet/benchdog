import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { click, currentURL, findAll, visit } from '@ember/test-helpers'

import { setupBackend } from '../helpers.ts'

module('Acceptance | audience', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  test('lists the groups, with the source and the flags that use each one', async function (assert) {
    backend().groups.staff = actor => actor.id === 'user:1'
    backend().groups.admins = () => false
    backend().audience.groups = [{ key: 'staff', description: 'People who work here.' }]
    await backend().seed('development', { key: 'a', gates: { groups: ['staff', 'old-crew'] } })
    await backend().seed('development', { key: 'b', gates: { groups: ['staff'] } })
    await visit('/')
    await click('[data-test-nav-audience]')

    assert.strictEqual(currentURL(), '/audience')
    assert.deepEqual(
      findAll('[data-test-group-row]').map(row => [
        row.getAttribute('data-test-group-row'),
        row.querySelector('[data-test-group-about]')!.textContent!.trim(),
        row.querySelector('[data-test-group-source]')!.textContent!.trim(),
        row.querySelector('[data-test-group-used]')!.textContent!.replace(/\s+/g, ' ').trim(),
      ]),
      [
        ['admins', '', 'In code', 'Not used'],
        ['old-crew', '', 'Not registered', '1 flag: a'],
        ['staff', 'People who work here.', 'In code', '2 flags: a b'],
      ],
    )
    assert.dom('[data-test-new-group]').doesNotExist('groups are read-only')

    await click('[data-test-group-row="staff"] [data-test-group-used] a')
    assert.strictEqual(currentURL(), '/flags/a')
  })

  test('says that a saved audience is a segment, with a link', async function (assert) {
    await visit('/audience')
    assert.dom('[data-test-groups-empty]').exists()
    await click('[data-test-segments-link]')
    assert.strictEqual(currentURL(), '/segments')
  })

  test('lists the actor types, and says if the lookup works', async function (assert) {
    backend().audience.actorTypes = [{ type: 'user', label: 'A person' }, { type: 'device' }]
    await visit('/audience')
    assert.deepEqual(
      findAll('[data-test-actor-type]').map(row => row.textContent!.replace(/\s+/g, ' ').trim()),
      ['user A person Ids only', 'device Ids only'],
    )
    assert.dom('[data-test-actor-types-note]').includesText('createAdminApi')

    backend().audience.lookupActors = () => []
    await visit('/')
    await visit('/audience')
    assert.dom('[data-test-actor-type="user"]').includesText('Lookup works')
  })

  test('says so when the backend does not have the audience API', async function (assert) {
    backend().noAudience = true
    await visit('/audience')
    assert.dom('[data-test-no-audience]').includesText('does not have the audience API')
    assert.dom('[data-test-group-row]').doesNotExist()
  })
})
