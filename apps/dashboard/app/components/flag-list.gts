import Component from '@glimmer/component'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import { Badge, Table } from '@ember-joinery/ember'
import type { Flag, FlagUsage } from '@benchdog-ts/core'

import { selectRow } from '../row-select.ts'
import { summarize } from '../summary.ts'

interface Signature {
  Args: {
    /** The flags to show, in order: the page filters them. */
    flags: Flag[]
    usage: Record<string, FlagUsage>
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
 * The table of flags. The key opens the flag page. A click on the row
 * or its Show link shows the flag in the inspector (the console workspace PRD, FR-1).
 */
export default class FlagList extends Component<Signature> {
  get rows() {
    return this.args.flags.map(flag => ({ flag, summary: summarize(flag), usage: this.args.usage[flag.key] }))
  }

  <template>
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
            {{#each this.rows as |row|}}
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
  </template>
}

