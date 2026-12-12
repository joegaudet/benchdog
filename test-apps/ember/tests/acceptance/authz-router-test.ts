import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { currentURL, settled, visit } from '@ember/test-helpers'
import type RouterService from '@ember/routing/router-service'
import { ember } from '@harnessed-ts/ember'
import { authzFetch, authzRequestHandler } from '@benchdog-ts/ember/authz'
import type AuthzService from '@benchdog-ts/ember/services/authz'
import { authzBridge, setupAuthz, signInAs, signOut } from '@benchdog-ts/ember/authz/test-support'

import { AppNav, InvoiceView } from '../harnesses/authz.ts'

const val = { id: 'val', kind: 'user' as const, roles: ['viewer'], tenant: 't1' }

/** Runs a query-param transition that the guard can stop, and waits for the app to settle. */
async function go(
  owner: { lookup(name: string): unknown },
  options: { queryParams: Record<string, unknown> },
) {
  const router = owner.lookup('service:router') as RouterService
  try {
    await router.transitionTo(options)
  } catch {
    // The guard stopped the transition.
  }
  await settled()
}

module('Acceptance | authz router guard', function (hooks) {
  setupApplicationTest(hooks)

  module('signed out', function (hooks) {
    setupAuthz(hooks)

    test('goes to sign-in, starts the sign-in flow, and retries the target after the sign-in', async function (assert) {
      await visit('/invoices/i1')
      assert.strictEqual(currentURL(), '/sign-in')
      assert.strictEqual(authzBridge().signInCalls, 1)
      await signInAs(val, { 'read:invoice': true })
      assert.strictEqual(currentURL(), '/invoices/i1')
      await new InvoiceView(ember()).title().should.equal('Invoice i1')
    })

    test('a route with no requirement opens', async function (assert) {
      await visit('/')
      assert.strictEqual(currentURL(), '/')
    })
  })

  module('signed in', function (hooks) {
    setupAuthz(hooks, {
      principal: val,
      decisions: {
        'read:invoice': true,
        'read:invoice:i2': false,
        'read:org': true,
        'read:report': true,
        'read:report:r2': false,
      },
    })

    test('checks each route of a nested transition, with the id from the params', async function (assert) {
      await visit('/invoices/i1')
      assert.strictEqual(currentURL(), '/invoices/i1')
      await visit('/invoices/i2')
      assert.strictEqual(currentURL(), '/forbidden')
    })

    test('checks a transition that changes only query params', async function (assert) {
      await visit('/invoices')
      assert.strictEqual(currentURL(), '/invoices')
      await go(this.owner, { queryParams: { archived: true } })
      assert.strictEqual(currentURL(), '/forbidden')
    })

    test('checks the tenant of the route', async function (assert) {
      await visit('/orgs/t1')
      assert.strictEqual(currentURL(), '/orgs/t1')
      await visit('/orgs/t2')
      assert.strictEqual(currentURL(), '/forbidden')
    })

    test('checks the id from the model after the model loads', async function (assert) {
      await visit('/reports/r1')
      assert.strictEqual(currentURL(), '/reports/r1')
      await visit('/reports/r2')
      assert.strictEqual(currentURL(), '/forbidden')
    })

    test('checks a route that the host declares by name', async function (assert) {
      await visit('/billing')
      assert.strictEqual(currentURL(), '/forbidden')
      await signInAs(val, { 'read:billing': true })
      await visit('/billing')
      assert.strictEqual(currentURL(), '/billing')
    })

    test('can-visit shows only the links that the guard allows, and updates', async function (assert) {
      await visit('/')
      const nav = new AppNav(ember())
      assert.deepEqual(await nav.links.texts(), ['Invoice i1'])
      assert.strictEqual(await nav.link('billing').count(), 0)
      await signOut()
      assert.strictEqual(await nav.links.count(), 0)
    })

    test('a fetch adds the token; 401 goes to sign-in and 403 to the forbidden route', async function (assert) {
      const authz = this.owner.lookup('service:authz') as AuthzService
      await visit('/')
      const seen: (string | null)[] = []
      let status = 200
      const fetch = authzFetch(authz, (_input, init) => {
        seen.push(new Headers(init?.headers).get('authorization'))
        return Promise.resolve(new Response(null, { status }))
      })
      await fetch('/api/invoices')
      assert.deepEqual(seen, ['Bearer test:val'])
      status = 403
      await fetch('/api/invoices')
      await settled()
      assert.strictEqual(currentURL(), '/forbidden')
      status = 401
      authzBridge().payload = { principal: null, decisions: {} }
      await fetch('/api/invoices')
      await settled()
      assert.strictEqual(currentURL(), '/sign-in')
      assert.strictEqual(authzBridge().signInCalls, 1)
    })

    test('the WarpDrive handler adds the token, and a 403 error goes to the forbidden route', async function (assert) {
      const authz = this.owner.lookup('service:authz') as AuthzService
      await visit('/')
      const handler = authzRequestHandler(authz)
      const ok = await handler.request<string>({ request: { url: '/api/a' } }, request =>
        Promise.resolve(request.headers?.get('authorization')),
      )
      assert.strictEqual(ok, 'Bearer test:val')
      await assert.rejects(
        handler.request({ request: { url: '/api/b' } }, () =>
          Promise.reject(Object.assign(new Error('Forbidden'), { status: 403 })),
        ),
      )
      await settled()
      assert.strictEqual(currentURL(), '/forbidden')
    })
  })
})
