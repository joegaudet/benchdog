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

  /** Production, or an environment that needs approvals: the shell marks it, so no one edits it by accident. */
  get isLive() {
    return this.session.current?.protected === true || /^prod/.test(this.session.environment)
  }

  <template>
    <div class="bd-shell" data-live={{if this.isLive "true"}}>
      <aside class="bd-sidebar">
        <a class="bd-brand" href="#/"><img src="./favicon.svg" alt="" width="28" height="28" />Benchdog</a>
        <nav class="bd-nav" aria-label="Main">
          <LinkTo @route="index">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 17V3m0 1h9l-1.5 3L13 10H4" /></svg>
            Flags
          </LinkTo>
          <LinkTo @route="segments" data-test-nav-segments>
            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="7.5" cy="8" r="2.5" /><circle cx="13" cy="8" r="2.5" /><path d="M3 16c.6-2.3 2.4-3.5 4.5-3.5s3.9 1.2 4.5 3.5M11 12.6c.6-.1 1.3-.1 2 0 2.1.3 3.5 1.5 4 3.4" /></svg>
            Segments
          </LinkTo>
          <LinkTo @route="audience" data-test-nav-audience>
            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="7" r="3" /><path d="M4 17c.7-3 3-4.5 6-4.5s5.3 1.5 6 4.5" /></svg>
            Audience
          </LinkTo>
          <LinkTo @route="approvals">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 3.5 5v4.5c0 4 2.8 6.8 6.5 8 3.7-1.2 6.5-4 6.5-8V5L10 2.5Z" /><path d="m7 10 2 2 4-4" /></svg>
            Approvals
          </LinkTo>
          {{#if this.session.observe}}
            <LinkTo @route="events" data-test-nav-events>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 15l4-5 3 3 4-6 3 4" /></svg>
              Events
            </LinkTo>
            <LinkTo @route="experiments" data-test-nav-experiments>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 3v5l-4 8h12l-4-8V3M7 3h6" /></svg>
              Experiments
            </LinkTo>
            <LinkTo @route="issues" data-test-nav-issues>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3 2.5 16.5h15L10 3Z" /><path d="M10 8v4M10 14.5v.5" /></svg>
              Issues
            </LinkTo>
            <LinkTo @route="traces" data-test-nav-traces>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h8M6 10h8M9 15h8" /></svg>
              Traces
            </LinkTo>
            <LinkTo @route="logs" data-test-nav-logs>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4h12M4 8h12M4 12h8M4 16h10" /></svg>
              Logs
            </LinkTo>
            <LinkTo @route="replays" data-test-nav-replays>
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="m8.5 7.5 4 2.5-4 2.5z" /></svg>
              Replays
            </LinkTo>
            <LinkTo @route="alerts" data-test-nav-alerts>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 14V9a5 5 0 0 1 10 0v5l1.5 2h-13z" /><path d="M8.5 17.5a1.5 1.5 0 0 0 3 0" /></svg>
              Alerts
            </LinkTo>
            <LinkTo @route="privacy" data-test-nav-privacy>
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="9" width="10" height="8" rx="1" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>
              Privacy
            </LinkTo>
            <LinkTo @route="consent" data-test-nav-consent>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5 8 14l8-8" /></svg>
              Consent
            </LinkTo>
            <LinkTo @route="subjects" data-test-nav-subjects>
              <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="7" r="3" /><path d="M4 17c.7-3 3-4.5 6-4.5s5.3 1.5 6 4.5" /></svg>
              Data requests
            </LinkTo>
          {{/if}}
          <LinkTo @route="audit">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h7l3.5 3.5v11.5H5z" /><path d="M8 9h5M8 12h5M8 15h3" /></svg>
            Audit log
          </LinkTo>
          {{#if this.session.authz}}
            <LinkTo @route="access.roles" data-test-nav-access>
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="9" width="12" height="8.5" rx="1.5" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>
              Access
            </LinkTo>
          {{/if}}
        </nav>
        <div class="bd-sidebar-foot">
          <label class="bd-env">
            <span class="bd-env-label">Environment</span>
            <span class="bd-env-select">
              <select data-test-environment {{on "change" this.switchEnvironment}}>
                {{#each this.session.environments as |e|}}
                  <option value={{e.name}} selected={{if (eq e.name this.session.environment) true}}>{{e.name}}</option>
                {{/each}}
              </select>
            </span>
          </label>
          <span class="bd-user" data-test-user>
            <span class="bd-avatar" aria-hidden="true">{{initial this.session.me.user.id}}</span>
            <span class="bd-user-id">{{this.session.me.user.id}}</span>
            <Badge @variant="secondary">{{this.session.currentRole}}</Badge>
          </span>
        </div>
      </aside>
      <div class="bd-content">
        {{#if this.isLive}}
          <div class="bd-live-banner">{{this.session.environment}}</div>
        {{/if}}
        <main class="bd-main">{{outlet}}</main>
      </div>
    </div>
  </template>
}

function eq(a: unknown, b: unknown) {
  return a === b
}

const initial = (id: string | undefined) => (id ?? '?').charAt(0).toUpperCase()
