import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { Can, can } from '@benchdog-ts/ember/authz'
import type AuthzService from '@benchdog-ts/ember/services/authz'
import { ember } from '@harnessed-ts/ember'

import { ShownBlocks } from '../harnesses/blocks.ts'

const payload = {
  principal: { id: 'val', kind: 'user' as const, roles: ['viewer'] },
  decisions: { 'read:invoice': true, 'void:invoice:i1': true },
}

module('Integration | authz', function (hooks) {
  setupRenderingTest(hooks)

  hooks.beforeEach(function () {
    ;(this.owner.lookup('service:authz') as AuthzService).update(payload)
  })

  test('the can helper reads a decision of the server', async function () {
    await render(
      <template>
        <div data-testid="blocks">
          {{#if (can "void" "invoice" "i1")}}<button data-testid="void" type="button">Void</button>{{/if}}
          {{#if (can "void" "invoice" "i2")}}<button data-testid="other" type="button">Void</button>{{/if}}
        </div>
      </template>,
    )
    await new ShownBlocks(ember()).names().should.eql(['void'])
  })

  test('<Can> shows its block, or the else block', async function () {
    await render(
      <template>
        <div data-testid="blocks">
          <Can @action="read" @kind="invoice">
            <:default><p data-testid="yes">read</p></:default>
            <:else><p data-testid="no">no</p></:else>
          </Can>
        </div>
      </template>,
    )
    await new ShownBlocks(ember()).names().should.eql(['yes'])
  })

  test('templates render again when the decisions change', async function () {
    await render(
      <template>
        <div data-testid="blocks">{{#if (can "read" "invoice")}}<p data-testid="read">read</p>{{/if}}</div>
      </template>,
    )
    const blocks = new ShownBlocks(ember())
    await blocks.names().should.eql(['read'])
    ;(this.owner.lookup('service:authz') as AuthzService).update({ principal: null, decisions: {} })
    await settled()
    await blocks.names().should.eql([])
  })
})
