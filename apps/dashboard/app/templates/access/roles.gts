import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import type RouterService from '@ember/routing/router-service'
import { Alert, Badge, Button } from '@ember-joinery/ember'

import type ApiService from '../../services/api.ts'
import type { AuthzRoles } from '../../services/api.ts'
import type SessionService from '../../services/session.ts'
import { messageOf, valueOf } from '../../components/access-form.ts'

export default class AccessRoles extends Component<{ Args: { model: AuthzRoles } }> {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService
  @tracked name = ''
  @tracked permissions = ''
  @tracked reason = ''
  @tracked error = ''

  get rows() {
    const { code, store, roles } = this.args.model
    return Object.keys(roles)
      .sort()
      .map(name => ({
        name,
        permissions: roles[name]!.permissions.join(', '),
        source: Object.hasOwn(store, name) ? (Object.hasOwn(code, name) ? 'store (replaces code)' : 'store') : 'code',
        stored: Object.hasOwn(store, name),
      }))
  }

  get canWrite() {
    return this.session.allowed('authz.role.write')
  }

  setName = (e: Event) => (this.name = valueOf(e))
  setPermissions = (e: Event) => (this.permissions = valueOf(e))
  setReason = (e: Event) => (this.reason = valueOf(e))

  save = async (e: Event) => {
    e.preventDefault()
    this.error = ''
    try {
      const permissions = this.permissions.split(',').map(p => p.trim()).filter(Boolean)
      await this.api.putAuthzRole(this.name.trim(), { permissions }, this.reason)
      this.name = ''
      this.permissions = ''
      await this.router.refresh()
    } catch (err) {
      this.error = messageOf(err)
    }
  }

  remove = async (name: string) => {
    this.error = ''
    try {
      await this.api.deleteAuthzRole(name, this.reason)
      await this.router.refresh()
    } catch (err) {
      this.error = messageOf(err)
    }
  }

  <template>
    <section data-testid="access-roles">
      {{#if this.error}}
        <Alert @variant="destructive" data-testid="access-error" as |a|><a.Description>{{this.error}}</a.Description></Alert>
      {{/if}}
      <table class="bd-table">
        <caption class="bd-sr-only">Roles</caption>
        <thead><tr><th scope="col">Role</th><th scope="col">Permissions</th><th scope="col">From</th><th scope="col"><span class="bd-sr-only">Actions</span></th></tr></thead>
        <tbody>
          {{#each this.rows as |row|}}
            <tr data-testid="role-{{row.name}}">
              <th scope="row" data-testid="role-name">{{row.name}}</th>
              <td><code>{{row.permissions}}</code></td>
              <td><Badge @variant="secondary">{{row.source}}</Badge></td>
              <td>
                {{#if this.canWrite}}
                  {{#if row.stored}}
                    <Button @variant="outline" data-testid="role-delete-{{row.name}}" {{on "click" (fn this.remove row.name)}}>Delete</Button>
                  {{/if}}
                {{/if}}
              </td>
            </tr>
          {{/each}}
        </tbody>
      </table>
      {{#if this.canWrite}}
        <form class="bd-card bd-card-padded bd-access-form" {{on "submit" this.save}}>
          <h2>Add or change a role</h2>
          <label>Name <input data-testid="role-name-field" value={{this.name}} {{on "input" this.setName}} /></label>
          <label>Permissions (comma-separated, for example invoice.read, invoice.*) <input data-testid="role-permissions-field" value={{this.permissions}} {{on "input" this.setPermissions}} /></label>
          <label>Reason <input data-testid="access-reason" value={{this.reason}} {{on "input" this.setReason}} /></label>
          <Button type="submit" data-testid="role-save">Save the role</Button>
        </form>
      {{/if}}
    </section>
  </template>
}
