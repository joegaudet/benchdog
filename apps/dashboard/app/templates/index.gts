import Component from '@glimmer/component'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { LinkTo } from '@ember/routing'
import { Badge, Table, buttonClasses } from '@ember-joinery/ember'
import type { Flag, FlagUsage } from '@benchdog-ts/core'

import PageToolbar from '../components/page-toolbar.gts'
import QueryBar from '../components/query-bar.gts'
import type IndexController from '../controllers/index.ts'
import { FLAG_CHIPS, type FlagChip, inFlagChip, summarize } from '../summary.ts'
import type SessionService from '../services/session.ts'

interface Signature {
  Args: { model: { flags: Flag[]; usage: Record<string, FlagUsage> }; controller: IndexController }
}

const DAY = 86_400_000

/** "today", "1 day ago", "12 days ago", or "never". */
function ago(iso: string | null | undefined): string {
  if (!iso) return 'never'
  const days = Math.floor((Date.now() - Date.parse(iso)) / DAY)
  return days <= 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`
}

export default class Flags extends Component<Signature> {
  @service declare session: SessionService

  get query() {
    return this.args.controller.q
  }

  /** The chips of the board, each with its count of flags (FR-12 of the console workspace PRD). */
  get chips() {
    const { flags, usage } = this.args.model
    return FLAG_CHIPS.map(chip => ({
      ...chip,
      count: flags.filter(flag => inFlagChip(chip.id, flag, usage[flag.key])).length,
    }))
  }

  get flags() {
    const q = this.query.trim().toLowerCase()
    const chip = this.args.controller.chip as FlagChip | ''
    const { usage } = this.args.model
    return this.args.model.flags
      .filter(
        f =>
          (!chip || inFlagChip(chip, f, usage[f.key])) &&
          (!q ||
            f.key.includes(q) ||
            (f.tags ?? []).some(t => t.includes(q)) ||
            (f.owner ?? '').toLowerCase().includes(q)),
      )
      .map(flag => ({ flag, summary: summarize(flag), usage: usage[flag.key] }))
  }

  get sub() {
    return `${this.args.model.flags.length} in ${this.session.environment}`
  }

  buttonClass = buttonClasses({})

  <template>
    <PageToolbar @title="Flags" @sub={{this.sub}}>
      {{#if this.session.canWrite}}
        <LinkTo @route="new-flag" class={{this.buttonClass}} data-test-new-flag>
          <svg class="bd-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          New flag
        </LinkTo>
      {{/if}}
    </PageToolbar>
    <QueryBar
      @label="Search flags"
      @placeholder="Search flags, tags or owners"
      @query={{this.query}}
      @onQuery={{@controller.setQuery}}
      @chips={{this.chips}}
      @active={{@controller.chip}}
      @onChip={{@controller.setChip}}
      data-test-search
    />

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
            </t.Row>
          </t.Header>
          <t.Body>
            {{#each this.flags as |row|}}
              <t.Row data-test-flag={{row.flag.key}}>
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
              </t.Row>
            {{/each}}
          </t.Body>
        </Table>
      </div>
    {{else}}
      <div class="bd-card bd-empty-state">
        <svg class="bd-empty-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 17V3m0 1h9l-1.5 3L13 10H4" /></svg>
        <p class="bd-empty" data-test-empty>
          {{#if this.query}}No flag matches "{{this.query}}".{{else if @controller.chip}}No flag is in this filter.{{else}}No flags in {{this.session.environment}} yet.{{/if}}
        </p>
        {{#if this.query}}
          <p class="bd-empty-hint">Try another key, tag or owner.</p>
        {{else if @controller.chip}}
          <p class="bd-empty-hint">Turn off the chip to see each flag.</p>
        {{else if this.session.canWrite}}
          <p class="bd-empty-hint">Create a flag, then turn it on for the people who need it.</p>
          <LinkTo @route="new-flag" class={{this.buttonClass}}>New flag</LinkTo>
        {{/if}}
      </div>
    {{/if}}
  </template>
}

