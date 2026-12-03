import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { createAdminApi } from '@benchdog-ts/admin-api'
import { authzAdmin } from '@benchdog-ts/admin-api/authz'
import { MemoryGrantStore } from '@benchdog-ts/authz'
import { ElementsClient } from '@benchdog-ts/authz-elements'
import { MemberList } from '@benchdog-ts/ember/authz'
import { MemberListHarness } from '@benchdog-ts/ember/authz/harnesses'
import { MemoryStore } from '@benchdog-ts/core'

async function client() {
  const store = new MemoryGrantStore()
  await store.grant({ subject: 'u1', role: 'viewer', tenant: 'acme' })
  const handle = createAdminApi({
    store: new MemoryStore(),
    environments: [{ name: 'production' }],
    authenticate: () => ({ id: 'alice' }),
    roleFor: () => 'admin',
    basePath: '/api',
    authz: authzAdmin({
      store,
      policy: { roles: { viewer: { permissions: ['invoice.read'] }, accountant: { permissions: ['invoice.*'] } }, rules: [] },
      listUsers: () => [{ id: 'u1', name: 'Ana' }],
    }),
  })
  return new ElementsClient({ base: 'http://host.test/api', fetch: (url, init) => handle(new Request(url, init)) })
}

module('Integration | MemberList (Authz)', function (hooks) {
  setupRenderingTest(hooks)

  test('lists the members of a tenant, and changes a role', async function (assert) {
    const c = await client()
    await render(<template><MemberList @client={{c}} @tenant="acme" @reason="Admin area" /></template>)
    await settled()
    const list = new MemberListHarness(ember())
    assert.true((await list.members.texts())[0]!.includes('Ana (u1)'))
    assert.strictEqual(await list.roleOf('u1'), 'viewer')
    await list.setRole('u1', 'accountant')
    await settled()
    assert.deepEqual((await c.members('acme'))[0]!.roles, ['accountant'])
    assert.strictEqual(await list.roleOf('u1'), 'accountant')
  })
})
