import Component from '@glimmer/component'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { LinkTo } from '@ember/routing'
import { Badge } from '@ember-joinery/ember'
import type RouterService from '@ember/routing/router-service'

import type SessionService from '../services/session.ts'

export default class Application extends Component {
  @service declare session: SessionService
  @service declare router: RouterService

  switchEnvironment = (event: Event) => {
    this.session.environment = (event.target as HTMLSelectElement).value
    void this.router.refresh()
  }

  <template>
    <div class="bd-shell">
      <header class="bd-header">
        <a class="bd-brand" href="#/"><img src="./favicon.svg" alt="" width="28" height="28" />Benchdog</a>
        <nav class="bd-nav" aria-label="Main">
          <LinkTo @route="index">Flags</LinkTo>
          <LinkTo @route="approvals">Approvals</LinkTo>
          <LinkTo @route="audit">Audit log</LinkTo>
        </nav>
        <label class="bd-env">
          <span>Environment</span>
          <select data-test-environment {{on "change" this.switchEnvironment}}>
            {{#each this.session.environments as |e|}}
              <option value={{e.name}} selected={{if (eq e.name this.session.environment) true}}>{{e.name}}</option>
            {{/each}}
          </select>
        </label>
        <span class="bd-user" data-test-user>
          {{this.session.me.user.id}}
          <Badge @variant="secondary">{{this.session.currentRole}}</Badge>
        </span>
      </header>
      <main class="bd-main">{{outlet}}</main>
    </div>
  </template>
}

function eq(a: unknown, b: unknown) {
  return a === b
}
