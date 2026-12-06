import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { Can, can } from '@benchdog-ts/ember/authz'
import type AuthzService from '@benchdog-ts/ember/services/authz'

const payload = {
  principal: { id: 'val', kind: 'user' as const, roles: ['viewer'] },
  decisions: { 'read:invoice': true, 'void:invoice:i1': true },
}

module('Integration | authz', function (hooks) {
  setupRenderingTest(hooks)

  hooks.beforeEach(function () {
    ;(this.owner.lookup('service:authz') as AuthzService).update(payload)
  })

  test('the can helper reads a decision of the server', async function (assert) {
    await render(
      <template>
        {{#if (can "void" "invoice" "i1")}}<button id="void" type="button">Void</button>{{/if}}
        {{#if (can "void" "invoice" "i2")}}<button id="other" type="button">Void</button>{{/if}}
      </template>,
    )
    assert.dom('#void').exists()
    assert.dom('#other').doesNotExist()
  })

  test('<Can> shows its block, or the else block', async function (assert) {
    await render(
      <template>
        <Can @action="read" @kind="invoice">
          <:default><p id="yes">read</p></:default>
          <:else><p id="no">no</p></:else>
        </Can>
      </template>,
    )
    assert.dom('#yes').exists()
    assert.dom('#no').doesNotExist()
  })

  test('templates render again when the decisions change', async function (assert) {
    await render(<template>{{#if (can "read" "invoice")}}<p id="read">read</p>{{/if}}</template>)
    assert.dom('#read').exists()
    ;(this.owner.lookup('service:authz') as AuthzService).update({ principal: null, decisions: {} })
    await settled()
    assert.dom('#read').doesNotExist()
  })
})
