import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import { auditA11y, setupBackend } from '../helpers.ts'
import { ExplainPage, GrantsPage, RolesPage, UsersPage } from '../harnesses/access.ts'

module('Acceptance | access (Authz)', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  test('shows the Access link when the host has Authz', async function (assert) {
    await visit('/')
    assert.dom('[data-testid="nav-access"]').exists()
  })

  test('has no Access link when the host has no Authz', async function (assert) {
    backend().noAuthz = true
    await visit('/')
    assert.dom('[data-testid="nav-access"]').doesNotExist()
  })

  test('adds, lists and deletes a store role', async function (assert) {
    await visit('/access/roles')
    const page = new RolesPage(ember())
    assert.deepEqual(await page.names.texts(), ['accountant', 'viewer'])
    await page.add('auditor', 'invoice.read, audit.*', 'Quarter-end audit')
    assert.deepEqual(await page.names.texts(), ['accountant', 'auditor', 'viewer'])
    assert.true((await page.row('auditor').text()).includes('audit.*'))
    await auditA11y(assert)
    await page.remove('auditor', 'Audit is over')
    assert.deepEqual(await page.names.texts(), ['accountant', 'viewer'])
  })

  test('says why a role is not valid', async function (assert) {
    await visit('/access/roles')
    const page = new RolesPage(ember())
    await page.add('bad', 'invoice.re*', 'Try it')
    assert.true((await page.error.text()).includes('permission patterns'))
  })

  test('a viewer reads the roles, and cannot change them', async function (assert) {
    backend().user = { id: 'val' }
    await visit('/access/roles')
    assert.dom('[data-testid="role-save"]').doesNotExist()
  })

  test('grants and revokes a role', async function (assert) {
    await visit('/access/grants')
    const page = new GrantsPage(ember())
    await page.add({ subject: 'auth0|1', role: 'accountant', tenant: 'org_acme' }, 'New accountant')
    await page.add({ subject: 'auth0|1', role: 'viewer', deny: true }, 'No reads')
    assert.deepEqual(await page.rows.texts(), [
      'auth0|1 accountant allow org_acme',
      'auth0|1 viewer deny global',
    ])
    await auditA11y(assert)
    await page.revoke(1, 'Undo')
    assert.strictEqual(await page.rows.count(), 1)
  })

  test('shows the effective roles and permissions of a user', async function (assert) {
    await backend().authzStore.grant({ subject: 'auth0|1', role: 'accountant', tenant: 'org_acme' })
    await visit('/access/users')
    const page = new UsersPage(ember())
    assert.deepEqual(await page.users.texts(), ['auth0|1'])
    await page.show('auth0|1', 'org_acme')
    assert.deepEqual(await page.effectiveRoles.texts(), ['accountant'])
    assert.deepEqual(await page.effectivePermissions.texts(), ['invoice.*'])
    await page.show('auth0|1', 'other')
    assert.strictEqual(await page.effectiveRoles.count(), 0)
    await auditA11y(assert)
  })

  test('explains a decision, step by step', async function (assert) {
    await backend().authzStore.grant({ subject: 'auth0|1', role: 'accountant' })
    await visit('/access/explain')
    const page = new ExplainPage(ember())
    await page.explain({
      subject: 'auth0|1',
      action: 'approve',
      kind: 'invoice',
      id: 'i1',
      context: '{"freeze": true}',
    })
    assert.true((await page.result.text()).includes('DENY'))
    assert.true((await page.result.text()).includes('rule:freeze'))
    assert.true((await page.steps.texts()).some(t => t.includes('freeze') && t.includes('matched')))
    await auditA11y(assert)
  })
})
