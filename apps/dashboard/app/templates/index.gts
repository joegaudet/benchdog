import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { LinkTo } from '@ember/routing'
import { Badge, Input, Table, buttonClasses } from '@ember-joinery/ember'
import type { Flag } from '@benchdog-ts/core'

import { summarize } from '../summary.ts'
import type SessionService from '../services/session.ts'

interface Signature {
  Args: { model: Flag[] }
}

export default class Flags extends Component<Signature> {
  @service declare session: SessionService
  @tracked query = ''

  get flags() {
    const q = this.query.trim().toLowerCase()
    return this.args.model
      .filter(f => !q || f.key.includes(q) || (f.tags ?? []).some(t => t.includes(q)))
      .map(flag => ({ flag, summary: summarize(flag) }))
  }

  search = (value: string) => (this.query = value)
  buttonClass = buttonClasses({})

  <template>
    <div class="bd-toolbar">
      <h1>Flags <small>in {{this.session.environment}}</small></h1>
      <Input
        type="search"
        placeholder="Search flags or tags"
        aria-label="Search flags"
        data-test-search
        @value={{this.query}}
        @onValueChange={{this.search}}
      />
      {{#if this.session.canWrite}}
        <LinkTo @route="new-flag" class={{this.buttonClass}} data-test-new-flag>New flag</LinkTo>
      {{/if}}
    </div>

    {{#if this.flags.length}}
      <Table as |t|>
        <t.Header>
          <t.Row>
            <t.Head>Flag</t.Head>
            <t.Head>Type</t.Head>
            <t.Head>Who gets it</t.Head>
            <t.Head>Tags</t.Head>
          </t.Row>
        </t.Header>
        <t.Body>
          {{#each this.flags as |row|}}
            <t.Row data-test-flag={{row.flag.key}}>
              <t.Cell><LinkTo @route="flag" @model={{row.flag.key}}>{{row.flag.key}}</LinkTo></t.Cell>
              <t.Cell>{{if row.flag.type row.flag.type "boolean"}}</t.Cell>
              <t.Cell><span class="bd-state bd-state-{{row.summary.tone}}" data-test-state>{{row.summary.text}}</span></t.Cell>
              <t.Cell>{{#each row.flag.tags as |tag|}}<Badge @variant="outline">{{tag}}</Badge> {{/each}}</t.Cell>
            </t.Row>
          {{/each}}
        </t.Body>
      </Table>
    {{else}}
      <p class="bd-empty" data-test-empty>
        {{#if this.query}}No flag matches "{{this.query}}".{{else}}No flags in {{this.session.environment}} yet.{{/if}}
      </p>
    {{/if}}
  </template>
}

