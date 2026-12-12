// Jig story: `<Can>` and `canVisit` with a fake session. The `signedIn` control signs the fake
// principal in and out, so the links and the button show and hide.
import type AuthzService from '@benchdog-ts/ember/services/authz'
import { Can, canVisit } from '@benchdog-ts/ember/authz'
import { Button } from '@ember-joinery/ember'
import { fakeSessionBridge } from '@benchdog-ts/ember/authz/test-support'
import { ember } from '@harnessed-ts/ember'
import type { StoryContext, StoryDefinition } from '@jig-ts/core'

import { AppNav } from '../../tests/harnesses/authz.ts'

const payload = {
  principal: { id: 'val', kind: 'user' as const, roles: ['viewer'], tenant: 't1' },
  decisions: { 'read:invoice': true, 'read:invoice:i2': false, 'void:invoice': true },
}

const fail = (message: string) => {
  throw new Error(message)
}

export const story: StoryDefinition = {
  name: 'Authz/Can and canVisit',
  async setup({ owner }: StoryContext) {
    const bridge = fakeSessionBridge(payload)
    const authz = (owner as { lookup(n: string): unknown }).lookup('service:authz') as AuthzService
    await authz.connect({ bridge, load: bridge.load })
  },
  async play() {
    const nav = new AppNav(ember())
    const links = await nav.links.texts()
    if (links.join() !== 'Invoice i1') fail(`only the i1 link, not ${links.join()}`)
  },
}

export const template = <template>
  <nav data-testid="app-nav">
    {{#if (canVisit "invoices.show" "i1")}}<a data-testid="link-i1" href="#">Invoice i1</a>{{/if}}
    {{#if (canVisit "invoices.show" "i2")}}<a data-testid="link-i2" href="#">Invoice i2</a>{{/if}}
  </nav>
  <Can @action="void" @kind="invoice">
    <:default><Button @variant="destructive">Void</Button></:default>
  </Can>
</template>
