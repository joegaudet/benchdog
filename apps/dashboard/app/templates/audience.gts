import Component from '@glimmer/component'
import { service } from '@ember/service'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { Alert, Badge, Table, buttonClasses } from '@ember-joinery/ember'
import type { FlagSet } from '@benchdog-ts/core'

import { actorListOf, segmentUsers } from '../expression-model.ts'
import type { Audience } from '../services/api.ts'
import type SessionService from '../services/session.ts'

const flagCount = (n: number) => `${n} flag${n === 1 ? '' : 's'}:`

const actorCount = (n: number) => `${n} actor${n === 1 ? '' : 's'}`

interface Signature {
  Args: { model: { audience: Audience | null; set: FlagSet } }
}

export default class AudiencePage extends Component<Signature> {
  @service declare session: SessionService

  buttonClass = buttonClasses({ variant: 'outline' })

  /** The segments that are actor lists, with the flags that use each one. */
  get lists() {
    const set = this.args.model.set
    return Object.entries(set.segments ?? {})
      .flatMap(([name, expression]) => {
        const actors = actorListOf(expression)
        return actors ? [{ name, actors: actorCount(actors.length), flags: segmentUsers(set, name).flags }] : []
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  <template>
  <div class="bd-page-header">
    <div>
      <h1>Audience</h1>
      <p class="bd-subtitle bd-lede">The groups, the actor lists and the actor types that a flag can name. A flag form shows the groups in this list, so a wrong key cannot go in a flag.</p>
    </div>
  </div>

  {{#if @model.audience}}
    <section class="bd-card" aria-labelledby="bd-groups-title">
      <div class="bd-card-head">
        <h2 id="bd-groups-title">Groups</h2>
        <p class="bd-subtitle">A group is a function in the code of your app. You cannot change it here.</p>
      </div>
      {{#if @model.audience.groups.length}}
        <Table as |t|>
          <t.Header>
            <t.Row>
              <t.Head>Key</t.Head>
              <t.Head>What it means</t.Head>
              <t.Head>Source</t.Head>
              <t.Head>Used by</t.Head>
            </t.Row>
          </t.Header>
          <t.Body>
            {{#each @model.audience.groups key="key" as |g|}}
              <t.Row data-test-group-row={{g.key}}>
                <t.Cell class="bd-mono bd-segment-cell">{{g.key}}</t.Cell>
                <t.Cell class="bd-wrap" data-test-group-about>{{g.description}}</t.Cell>
                <t.Cell data-test-group-source>
                  {{#if g.registered}}
                    <Badge @variant="secondary">In code</Badge>
                  {{else}}
                    <Badge @variant="outline" class="bd-badge-warn" title="A flag names this group, but the app does not register it. No actor is in it.">Not registered</Badge>
                  {{/if}}
                </t.Cell>
                <t.Cell class="bd-wrap bd-used-by" data-test-group-used>
                  {{#if g.flags.length}}
                    <span class="bd-muted">{{flagCount g.flags.length}}</span>
                    {{#each g.flags as |key|}}
                      <LinkTo class="bd-flag-key" @route="flag" @model={{key}}>{{key}}</LinkTo>
                    {{/each}}
                  {{else}}
                    <span class="bd-muted">Not used</span>
                  {{/if}}
                </t.Cell>
              </t.Row>
            {{/each}}
          </t.Body>
        </Table>
      {{else}}
        <p class="bd-card-part bd-empty" data-test-groups-empty>No groups yet. Register a group in the code of your app, and it shows here.</p>
      {{/if}}
    </section>

  {{else}}
    <Alert data-test-no-audience as |a|>
      <a.Title>No audience data</a.Title>
      <a.Description>This backend does not have the audience API. The flag form takes actor ids and group names as text.</a.Description>
    </Alert>
  {{/if}}

  <section class="bd-card" aria-labelledby="bd-lists-title">
    <div class="bd-card-head bd-card-head-row">
      <div>
        <h2 id="bd-lists-title">Actor lists</h2>
        <p class="bd-subtitle">A list of actors that you keep in the dashboard. A rule or an expression gate names it.</p>
      </div>
      {{#if this.session.canWrite}}
        <LinkTo class={{this.buttonClass}} @route="segments" @query={{hash new="list"}} data-test-new-list>
          <svg class="bd-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          New actor list
        </LinkTo>
      {{/if}}
    </div>
    {{#if this.lists.length}}
      <Table as |t|>
        <t.Header>
          <t.Row>
            <t.Head>Key</t.Head>
            <t.Head>Actors</t.Head>
            <t.Head>Used by</t.Head>
          </t.Row>
        </t.Header>
        <t.Body>
          {{#each this.lists key="name" as |list|}}
            <t.Row data-test-list-row={{list.name}}>
              <t.Cell class="bd-mono bd-segment-cell">{{list.name}}</t.Cell>
              <t.Cell data-test-list-count>{{list.actors}}</t.Cell>
              <t.Cell class="bd-wrap bd-used-by" data-test-list-used>
                {{#if list.flags.length}}
                  <span class="bd-muted">{{flagCount list.flags.length}}</span>
                  {{#each list.flags as |key|}}
                    <LinkTo class="bd-flag-key" @route="flag" @model={{key}}>{{key}}</LinkTo>
                  {{/each}}
                {{else}}
                  <span class="bd-muted">Not used</span>
                {{/if}}
              </t.Cell>
            </t.Row>
          {{/each}}
        </t.Body>
      </Table>
    {{else}}
      <p class="bd-card-part bd-empty" data-test-lists-empty>No actor lists in {{this.session.environment}} yet.</p>
    {{/if}}
    <p class="bd-card-foot" data-test-lists-note>
      An actor list is a segment. A segment can also have conditions, for example each actor on the pro plan.
      <LinkTo @route="segments" data-test-segments-link>Go to Segments</LinkTo>
    </p>
  </section>

  {{#if @model.audience}}
    <section class="bd-card" aria-labelledby="bd-types-title">
      <div class="bd-card-head">
        <h2 id="bd-types-title">Actor types</h2>
        <p class="bd-subtitle">The first part of an actor id. A lookup lets the flag form find an actor by name.</p>
      </div>
      <ul class="bd-actor-types">
        {{#each @model.audience.actorTypes key="type" as |t|}}
          <li data-test-actor-type={{t.type}}>
            <span class="bd-token-type bd-mono">{{t.type}}</span>
            <span class="bd-actor-type-label">{{t.label}}</span>
            {{#if t.lookup}}
              <span class="bd-lookup bd-lookup-on">Lookup works</span>
            {{else}}
              <span class="bd-lookup">Ids only</span>
            {{/if}}
          </li>
        {{else}}
          <li class="bd-muted" data-test-actor-types-empty>No actor types. The flag form takes each id as it is.</li>
        {{/each}}
      </ul>
      <p class="bd-card-foot" data-test-actor-types-note>
        The host sets the actor types and the lookup in the <code>audience</code> option of <code>createAdminApi</code>. With no lookup, the flag form takes each id as it is and shows no name.
      </p>
    </section>
  {{/if}}
  </template>
}
