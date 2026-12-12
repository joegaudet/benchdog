import Component from '@glimmer/component'
import { service } from '@ember/service'
import type Owner from '@ember/owner'
import { registerDestructor } from '@ember/destroyable'
import type RouterService from '@ember/routing/router-service'

import DashboardShell from '../components/dashboard-shell.gts'
import { navGroups } from '../navigation.ts'
import type NavCountsService from '../services/nav-counts.ts'
import type SessionService from '../services/session.ts'

export default class Application extends Component {
  @service declare session: SessionService
  @service declare router: RouterService
  @service('nav-counts') declare navCounts: NavCountsService

  constructor(owner: Owner, args: object) {
    super(owner, args)
    // After each transition (a new page, a new environment, a decision): the badge counts again.
    const load = () => void this.navCounts.load()
    this.router.on('routeDidChange', load)
    registerDestructor(this, () => this.router.off('routeDidChange', load))
    load()
  }

  /** The groups of the sidebar (FR-20), with the current page and the badge counts. */
  get groups() {
    return navGroups({
      observe: this.session.observe,
      authz: this.session.authz,
      migrate: this.navCounts.migrate,
      current: this.router.currentRouteName ?? 'index',
      counts: this.navCounts.counts,
    })
  }

  hrefFor = (route: string) => this.router.urlFor(route)

  navigate = (route: string) => void this.router.transitionTo(route)

  switchEnvironment = (name: string) => {
    this.session.environment = name
    void this.router.refresh()
  }

  get environmentNames() {
    return this.session.environments.map(e => e.name)
  }

  /** Production, or an environment that needs approvals: the shell marks it, so no one edits it by accident. */
  get isLive() {
    return this.session.current?.protected === true || /^prod/.test(this.session.environment)
  }

  <template>
    <DashboardShell
      @environment={{this.session.environment}}
      @environments={{this.environmentNames}}
      @userId={{this.session.me.user.id}}
      @role={{this.session.currentRole}}
      @live={{this.isLive}}
      @groups={{this.groups}}
      @hrefFor={{this.hrefFor}}
      @onNavigate={{this.navigate}}
      @onEnvironmentChange={{this.switchEnvironment}}
    >
      {{outlet}}
    </DashboardShell>
  </template>
}
