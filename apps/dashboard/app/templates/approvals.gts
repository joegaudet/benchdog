import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { fn, hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import type RouterService from '@ember/routing/router-service'
import { Alert, Badge, Button, Input } from '@ember-joinery/ember'
import type { Approval } from '@benchdog-ts/core'

import ListInspector from '../components/list-inspector.gts'
import type ApprovalsController from '../controllers/approvals.ts'
import { selectRow } from '../row-select.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

const describe = (a: Approval): string => {
  const c = a.change
  switch (c.kind) {
    case 'putFlag':
      return `Save the flag ${c.flag.key}`
    case 'deleteFlag':
      return `Delete the flag ${c.key}`
    case 'putSegment':
      return `Save the segment ${c.name}`
    case 'deleteSegment':
      return `Delete the segment ${c.name}`
  }
}

/** The change that waits, as JSON: the flag or the segment that it saves, or the key that it deletes. */
const changeJson = (a: Approval) => JSON.stringify(a.change, null, 2)
const eq = (a: unknown, b: unknown) => a === b

/**
 * The changes that wait for a second person, with the selected change in the inspector (the
 * console workspace PRD, FR-1 to FR-3): its change, the reason field, Approve and Reject.
 */
export default class ApprovalsPage extends Component<{
  Args: { model: Approval[]; controller: ApprovalsController }
}> {
  @service declare api: ApiService
  @service declare session: SessionService
  @service declare router: RouterService
  @tracked reason = ''
  @tracked error = ''

  get rows() {
    const me = this.session.me?.user.id
    const canDecide = this.session.can('approver')
    return this.args.model.map(approval => ({
      approval,
      text: describe(approval),
      own: approval.requestedBy === me,
      canDecide: canDecide && approval.requestedBy !== me,
    }))
  }

  get ids() {
    return this.args.model.map(a => a.id)
  }

  get selected() {
    return this.rows.find(row => row.approval.id === this.args.controller.sel)
  }

  /** A new selection starts with an empty reason and no error. */
  select = (id: string) => {
    this.reason = ''
    this.error = ''
    this.args.controller.select(id)
  }

  setReason = (value: string) => (this.reason = value)

  decide = async (id: string, decision: 'approve' | 'reject') => {
    this.error = ''
    if (!this.reason.trim()) {
      this.error = 'Say why, in the reason field.'
      return
    }
    try {
      await this.api.decide(this.session.environment, id, decision, this.reason)
      this.reason = ''
      // The route opens the next change of the queue.
      this.args.controller.close()
      await this.router.refresh()
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <ListInspector
      @label="Approval"
      @selected={{@controller.sel}}
      @ids={{this.ids}}
      @onSelect={{this.select}}
      @onClose={{@controller.close}}
    >
      <:list>
        <div class="bd-page-header">
          <div>
            <h1>Approvals</h1>
            <p class="bd-subtitle">Changes in {{this.session.environment}} that wait for a second person.</p>
          </div>
        </div>
        {{#if this.rows.length}}
          <ul class="bd-approvals">
            {{#each this.rows as |row|}}
              <li
                class="bd-card bd-card-padded bd-selectable-row"
                data-selected={{if (eq row.approval.id @controller.sel) "true"}}
                data-test-approval={{row.approval.id}}
                {{selectRow row.approval.id this.select}}
              >
                <p class="bd-approval-title">
                  <LinkTo @route="approvals" @query={{hash sel=row.approval.id}}><strong>{{row.text}}</strong></LinkTo>
                  <Badge @variant="secondary">{{row.approval.state}}</Badge>
                </p>
                <p class="bd-muted">Asked by {{row.approval.requestedBy}}: “{{row.approval.reason}}”</p>
                {{#if row.own}}
                  <p class="bd-empty">Another person must decide your request.</p>
                {{else unless row.canDecide}}
                  <p class="bd-empty">You need the approver role to decide.</p>
                {{/if}}
              </li>
            {{/each}}
          </ul>
        {{else}}
          <div class="bd-card bd-empty-state">
            <svg class="bd-empty-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 3.5 5v4.5c0 4 2.8 6.8 6.5 8 3.7-1.2 6.5-4 6.5-8V5L10 2.5Z" /><path d="m7 10 2 2 4-4" /></svg>
            <p class="bd-empty" data-test-empty>No changes wait for an approval in {{this.session.environment}}.</p>
          </div>
        {{/if}}
      </:list>
      <:pane as |pane|>
        {{#if this.selected}}
          {{#let this.selected as |row|}}
            <pane.Header><pane.Title>{{row.text}}</pane.Title></pane.Header>
            <pane.Body class="bd-inspector-body">
              <dl class="bd-kv">
                <dt>State</dt><dd><Badge @variant="secondary">{{row.approval.state}}</Badge></dd>
                <dt>Asked by</dt><dd>{{row.approval.requestedBy}}</dd>
                <dt>Reason</dt><dd>“{{row.approval.reason}}”</dd>
              </dl>
              <h3 class="bd-eyebrow">The change</h3>
              <pre class="bd-card bd-json" data-test-approval-change>{{changeJson row.approval}}</pre>
              {{#if this.error}}
                <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
              {{/if}}
              {{#if row.canDecide}}
                <Input
                  class="bd-reason"
                  aria-label="Reason for the decision"
                  placeholder="Reason for your decision"
                  data-test-decision-reason
                  @value={{this.reason}}
                  @onValueChange={{this.setReason}}
                />
                <div class="bd-actions">
                  <Button data-test-approve {{on "click" (fn this.decide row.approval.id "approve")}}>Approve</Button>
                  <Button @variant="outline" data-test-reject {{on "click" (fn this.decide row.approval.id "reject")}}>Reject</Button>
                </div>
              {{else if row.own}}
                <p class="bd-empty">Another person must decide your request.</p>
              {{else}}
                <p class="bd-empty">You need the approver role to decide.</p>
              {{/if}}
            </pane.Body>
          {{/let}}
        {{else}}
          <pane.Header><pane.Title>Approval</pane.Title></pane.Header>
          <pane.Body><p class="bd-muted" data-test-no-selection>This change does not wait any more.</p></pane.Body>
        {{/if}}
      </:pane>
    </ListInspector>
  </template>
}
