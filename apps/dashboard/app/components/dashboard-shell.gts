import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { AppShell, Badge } from '@ember-joinery/ember'

/**
 * The frame of the dashboard (FR-19): the Joinery `AppShell`, fullscreen, with the sidebar the
 * full height. The sidebar has the brand, the links of the `nav` block, the environment and the
 * user. The default block goes in `Main`, which is the one part that scrolls. A protected or
 * production environment (`@live`) gets a banner, the shell header, above the content.
 */
export default class DashboardShell extends Component<{
  Element: HTMLDivElement
  Args: {
    environment: string
    environments: readonly string[]
    userId: string | undefined
    role: string | undefined
    live: boolean
    onEnvironmentChange: (name: string) => void
  }
  Blocks: { nav: []; default: [] }
}> {
  change = (event: Event) =>
    this.args.onEnvironmentChange((event.target as HTMLSelectElement).value)

  <template>
    <AppShell @layout="alt" @fullscreen={{true}} @name="dashboard" class="bd-shell" data-live={{if @live "true"}} ...attributes as |shell|>
      {{#if @live}}
        <shell.Header @material={{false}} @scrollEdge="none" class="bd-live-banner" data-test-live-banner>{{@environment}}</shell.Header>
      {{/if}}
      <shell.Sidebar @label="Main" class="bd-sidebar">
        <a class="bd-brand" href="#/"><img src="./favicon.svg" alt="" width="28" height="28" />Benchdog</a>
        <div class="bd-nav">{{yield to="nav"}}</div>
        <div class="bd-sidebar-foot">
          <label class="bd-env">
            <span class="bd-env-label">Environment</span>
            <span class="bd-env-select">
              <select data-test-environment {{on "change" this.change}}>
                {{#each @environments as |name|}}
                  <option value={{name}} selected={{if (eq name @environment) true}}>{{name}}</option>
                {{/each}}
              </select>
            </span>
          </label>
          <span class="bd-user" data-test-user>
            <span class="bd-avatar" aria-hidden="true">{{initial @userId}}</span>
            <span class="bd-user-id">{{@userId}}</span>
            <Badge @variant="secondary">{{@role}}</Badge>
          </span>
        </div>
      </shell.Sidebar>
      <shell.Main class="bd-content">
        <div class="bd-main">{{yield}}</div>
      </shell.Main>
    </AppShell>
  </template>
}

const eq = (a: unknown, b: unknown) => a === b

const initial = (id: string | undefined) => (id ?? '?').charAt(0).toUpperCase()
