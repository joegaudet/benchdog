import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { Alert, Button } from '@ember-joinery/ember'

import type ApiService from '../../services/api.ts'
import { messageOf, valueOf } from '../../components/access-form.ts'

interface Effective {
  subject: string
  roles: string[]
  permissions: string[]
}

export default class AccessUsers extends Component<{ Args: { model: { id: string; name?: string }[] } }> {
  @service declare api: ApiService
  @tracked tenant = ''
  @tracked effective: Effective | null = null
  @tracked error = ''

  setTenant = (e: Event) => (this.tenant = valueOf(e))

  show = async (subject: string) => {
    this.error = ''
    try {
      const result = await this.api.effective(subject, this.tenant.trim() || undefined)
      this.effective = { subject, ...result }
    } catch (err) {
      this.error = messageOf(err)
    }
  }

  <template>
    <section data-test-access-users>
      {{#if this.error}}
        <Alert @variant="destructive" data-test-access-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
      {{/if}}
      <label class="bd-access-tenant">Tenant <input data-test-user-tenant value={{this.tenant}} {{on "input" this.setTenant}} /></label>
      <ul class="bd-users">
        {{#each @model as |user|}}
          <li class="bd-card bd-card-padded">
            <span data-test-user-row>{{user.id}}</span>
            {{#if user.name}}<span class="bd-muted">{{user.name}}</span>{{/if}}
            <Button @variant="outline" data-test-user-show={{user.id}} aria-label="Effective permissions of {{user.id}}" {{on "click" (fn this.show user.id)}}>Effective permissions</Button>
          </li>
        {{else}}
          <li class="bd-empty">No users. The list comes from the directory, the host, or the grants.</li>
        {{/each}}
      </ul>
      {{#if this.effective}}
        <div class="bd-card bd-card-padded" data-test-effective>
          <h2>{{this.effective.subject}}</h2>
          <h3>Roles</h3>
          <ul>{{#each this.effective.roles as |r|}}<li data-test-effective-role>{{r}}</li>{{else}}<li class="bd-empty">No roles in this tenant.</li>{{/each}}</ul>
          <h3>Permissions</h3>
          <ul>{{#each this.effective.permissions as |p|}}<li><code data-test-effective-permission>{{p}}</code></li>{{/each}}</ul>
        </div>
      {{/if}}
    </section>
  </template>
}
