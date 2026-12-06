import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { waitForPromise } from '@ember/test-waiters'
import type Owner from '@ember/owner'
import type { ElementsClient, Member } from '@benchdog-ts/authz-elements'

interface Signature {
  Args: {
    client: ElementsClient
    tenant: string
    /** The reason that goes in the audit log for each change. */
    reason: string
  }
}

const eq = (a: unknown, b: unknown) => a === b
const first = (list: string[]) => list[0] ?? ''

/** The members of a tenant, each with a role picker (`@benchdog-ts/authz-elements`). */
export default class MemberList extends Component<Signature> {
  @tracked members: Member[] = []
  @tracked roles: string[] = []
  @tracked error = ''

  constructor(owner: Owner, args: Signature['Args']) {
    super(owner, args)
    void waitForPromise(this.load())
  }

  async load() {
    try {
      const [members, roles] = await Promise.all([
        this.args.client.members(this.args.tenant),
        this.args.client.roles(),
      ])
      this.members = members
      this.roles = roles
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  change = (id: string, event: Event) => {
    const role = (event.target as HTMLSelectElement).value
    this.error = ''
    void waitForPromise(
      (async () => {
        try {
          await this.args.client.setRole(id, this.args.tenant, role === '' ? null : role, this.args.reason)
          await this.load()
        } catch (e) {
          this.error = e instanceof Error ? e.message : String(e)
        }
      })(),
    )
  }

  <template>
    <div class="bd-members" data-testid="member-list">
      {{#if this.error}}<p role="alert">{{this.error}}</p>{{/if}}
      <ul>
        {{#each this.members as |m|}}
          <li data-testid="member">
            <span>{{#if m.name}}{{m.name}} ({{m.id}}){{else}}{{m.id}}{{/if}}</span>
            <select aria-label="Role of {{m.id}}" data-testid="role-picker-{{m.id}}" {{on "change" (fn this.change m.id)}}>
              <option value="">No role</option>
              {{#each this.roles as |r|}}
                <option value={{r}} selected={{eq r (first m.roles)}}>{{r}}</option>
              {{/each}}
            </select>
          </li>
        {{/each}}
      </ul>
    </div>
  </template>
}
