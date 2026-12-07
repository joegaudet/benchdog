import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { Badge, Input, Table, buttonClasses } from '@ember-joinery/ember'
import type { Flag, FlagUsage } from '@benchdog-ts/core'

import { selectRow } from '../row-select.ts'
import { summarize } from '../summary.ts'
import type SessionService from '../services/session.ts'

interface Signature {
  Args: {
    model: { flags: Flag[]; usage: Record<string, FlagUsage> }
    /** The key of the flag in the inspector, or `''`. */
    selected?: string
    onSelect?: (key: string) => void
  }
}

const DAY = 86_400_000
const eq = (a: unknown, b: unknown) => a === b

/** "today", "1 day ago", "12 days ago", or "never". */
export function ago(iso: string | null | undefined): string {
  if (!iso) return 'never'
  const days = Math.floor((Date.now() - Date.parse(iso)) / DAY)
  return days <= 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`
}

/**
 * The flags of the environment, with a search. The key opens the flag page. A click on the row
 * or its Show link shows the flag in the inspector (the console workspace PRD, FR-1).
 */
export default class FlagList extends Component<Signature> {
  @service declare session: SessionService
  @tracked query = ''

  get flags() {
    const q = this.query.trim().toLowerCase()
    return this.args.model.flags
      .filter(
        f =>
          !q ||
          f.key.includes(q) ||
          (f.tags ?? []).some(t => t.includes(q)) ||
          (f.owner ?? '').toLowerCase().includes(q),
      )
      .map(flag => ({ flag, summary: summarize(flag), usage: this.args.model.usage[flag.key] }))
  }

  search = (value: string) => (this.query = value)
  buttonClass = buttonClasses({})

  <template>
    <div class="bd-page-header">
      <div>
        <h1>Flags</h1>
        <p class="bd-subtitle">Feature flags in {{this.session.environment}}</p>
      </div>
      {{#if this.session.canWrite}}
        <LinkTo @route="new-flag" class={{this.buttonClass}} data-test-new-flag>
          <svg class="bd-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          New flag
        </LinkTo>
      {{/if}}
    </div>
    <div class="bd-toolbar">
      <Input
        class="bd-search"
        type="search"
        placeholder="Search flags, tags or owners"
        aria-label="Search flags"
        data-test-search
        @value={{this.query}}
        @onValueChange={{this.search}}
      />
    </div>

    {{#if this.flags.length}}
      <div class="bd-card">
        <Table as |t|>
          <t.Header>
            <t.Row>
              <t.Head>Flag</t.Head>
              <t.Head>Type</t.Head>
              <t.Head>Who gets it</t.Head>
              <t.Head>Owner</t.Head>
              <t.Head>Last used</t.Head>
              <t.Head>Tags</t.Head>
              <t.Head><span class="bd-visually-hidden">Inspector</span></t.Head>
            </t.Row>
          </t.Header>
          <t.Body>
            {{#each this.flags as |row|}}
              <t.Row
                class="bd-selectable-row"
                data-selected={{if (eq row.flag.key @selected) "true"}}
                data-test-flag={{row.flag.key}}
                {{selectRow row.flag.key @onSelect}}
              >
                <t.Cell><LinkTo class="bd-flag-key" @route="flag" @model={{row.flag.key}}>{{row.flag.key}}</LinkTo></t.Cell>
                <t.Cell class="bd-muted">{{if row.flag.type row.flag.type "boolean"}}</t.Cell>
                <t.Cell><span class="bd-state bd-state-{{row.summary.tone}}" data-test-state>{{row.summary.text}}</span></t.Cell>
                <t.Cell class="bd-muted" data-test-owner>{{row.flag.owner}}</t.Cell>
                <t.Cell>
                  <span class="bd-muted" data-test-last-used>{{ago row.usage.lastEvaluatedAt}}</span>
                  {{#if row.usage.stale}}
                    <Badge @variant="outline" title={{row.usage.staleReason}} data-test-stale>Stale</Badge>
                  {{/if}}
                </t.Cell>
                <t.Cell>{{#each row.flag.tags as |tag|}}<Badge @variant="outline">{{tag}}</Badge> {{/each}}</t.Cell>
                <t.Cell class="bd-align-end">
                  <LinkTo @route="index" @query={{hash sel=row.flag.key}} aria-label="Show {{row.flag.key}}" data-test-select-flag={{row.flag.key}}>Show</LinkTo>
                </t.Cell>
              </t.Row>
            {{/each}}
          </t.Body>
        </Table>
      </div>
    {{else}}
      <div class="bd-card bd-empty-state">
        <svg class="bd-empty-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 17V3m0 1h9l-1.5 3L13 10H4" /></svg>
        <p class="bd-empty" data-test-empty>
          {{#if this.query}}No flag matches "{{this.query}}".{{else}}No flags in {{this.session.environment}} yet.{{/if}}
        </p>
        {{#if this.query}}
          <p class="bd-empty-hint">Try another key, tag or owner.</p>
        {{else if this.session.canWrite}}
          <p class="bd-empty-hint">Create a flag, then turn it on for the people who need it.</p>
          <LinkTo @route="new-flag" class={{this.buttonClass}}>New flag</LinkTo>
        {{/if}}
      </div>
    {{/if}}
  </template>
}

