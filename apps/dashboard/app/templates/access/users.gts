import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { waitForPromise } from '@ember/test-waiters'
import { Alert, Button } from '@ember-joinery/ember'
import { modifier } from 'ember-modifier'

import ListInspector from '../../components/list-inspector.gts'
import type AccessUsersController from '../../controllers/access/users.ts'
import type ApiService from '../../services/api.ts'
import { messageOf, valueOf } from '../../components/access-form.ts'

interface Effective {
  subject: string
  tenant: string
  roles: string[]
  permissions: string[]
}

type User = { id: string; name?: string }

const ids = (users: User[]) => users.map(u => u.id)

/** The users, with the effective roles and permissions of the selected user in the inspector. */
export default class AccessUsers extends Component<{
  Args: { model: User[]; controller: AccessUsersController }
}> {
  @service declare api: ApiService
  @tracked tenant = ''
  @tracked effective: Effective | null = null
  @tracked error = ''

  setTenant = (e: Event) => (this.tenant = valueOf(e))

  /** Loads the effective access of the selected user again when the user or the tenant changes. */
  load = modifier((_element: HTMLElement, [subject, tenant]: [string, string]) => {
    this.error = ''
    this.effective = null
    void waitForPromise(
      this.api
        .effective(subject, tenant.trim() || undefined)
        .then(result => {
          // An older answer must not replace the answer for the user and tenant of now.
          if (this.args.controller.sel === subject && this.tenant === tenant)
            this.effective = { subject, tenant, ...result }
        })
        .catch((err: unknown) => {
          this.error = messageOf(err)
        }),
    )
  })

  <template>
    <ListInspector
      @label="User"
      @selected={{@controller.sel}}
      @ids={{ids @model}}
      @onSelect={{@controller.select}}
      @onClose={{@controller.close}}
      data-test-access-users
    >
      <:list>
        {{#if this.error}}
          <Alert @variant="destructive" data-test-access-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
        {{/if}}
        <label class="bd-access-tenant">Tenant <input data-test-user-tenant value={{this.tenant}} {{on "input" this.setTenant}} /></label>
        <ul class="bd-users">
          {{#each @model as |user|}}
            <li class="bd-card bd-card-padded">
              <span data-test-user-row>{{user.id}}</span>
              {{#if user.name}}<span class="bd-muted">{{user.name}}</span>{{/if}}
              <Button @variant="outline" data-test-user-show={{user.id}} aria-label="Effective permissions of {{user.id}}" {{on "click" (fn @controller.select user.id)}}>Effective permissions</Button>
            </li>
          {{else}}
            <li class="bd-empty">No users. The list comes from the directory, the host, or the grants.</li>
          {{/each}}
        </ul>
      </:list>
      <:pane as |pane|>
        <pane.Header><pane.Title class="bd-mono">{{@controller.sel}}</pane.Title></pane.Header>
        <pane.Body class="bd-inspector-body" {{this.load @controller.sel this.tenant}}>
          {{#if this.effective}}
            <div data-test-effective>
              <h3>Roles</h3>
              <ul>{{#each this.effective.roles as |r|}}<li data-test-effective-role>{{r}}</li>{{else}}<li class="bd-empty">No roles in this tenant.</li>{{/each}}</ul>
              <h3>Permissions</h3>
              <ul>{{#each this.effective.permissions as |p|}}<li><code data-test-effective-permission>{{p}}</code></li>{{/each}}</ul>
            </div>
          {{/if}}
        </pane.Body>
      </:pane>
    </ListInspector>
  </template>
}
