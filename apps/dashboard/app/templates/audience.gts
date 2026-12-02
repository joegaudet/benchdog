import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Alert, Badge, Table } from '@ember-joinery/ember'

import type { Audience } from '../services/api.ts'

const flagCount = (n: number) => `${n} flag${n === 1 ? '' : 's'}:`

const AudiencePage: TOC<{ Args: { model: Audience | null } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Audience</h1>
      <p class="bd-subtitle bd-lede">The groups and the actor types that a flag can name. A flag form shows the groups in this list, so a wrong key cannot go in a flag.</p>
    </div>
  </div>

  {{#if @model}}
    <section class="bd-card" aria-labelledby="bd-groups-title">
      <div class="bd-card-head">
        <h2 id="bd-groups-title">Groups</h2>
        <p class="bd-subtitle">A group is a function in the code of your app. You cannot change it here.</p>
      </div>
      {{#if @model.groups.length}}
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
            {{#each @model.groups key="key" as |g|}}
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
      <p class="bd-card-foot">
        A saved audience that you edit in the dashboard is a segment.
        <LinkTo @route="segments" data-test-segments-link>Go to Segments</LinkTo>
      </p>
    </section>

    <section class="bd-card" aria-labelledby="bd-types-title">
      <div class="bd-card-head">
        <h2 id="bd-types-title">Actor types</h2>
        <p class="bd-subtitle">The first part of an actor id. A lookup lets the flag form find an actor by name.</p>
      </div>
      <ul class="bd-actor-types">
        {{#each @model.actorTypes key="type" as |t|}}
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
  {{else}}
    <Alert data-test-no-audience as |a|>
      <a.Title>No audience data</a.Title>
      <a.Description>This backend does not have the audience API. The flag form takes actor ids and group names as text.</a.Description>
    </Alert>
  {{/if}}
</template>

export default AudiencePage
