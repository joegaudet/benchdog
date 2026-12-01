import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import type RouterService from '@ember/routing/router-service'
import { Alert, Badge, Button, Input } from '@ember-joinery/ember'
import type { Approval } from '@benchdog-ts/core'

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

export default class ApprovalsPage extends Component<{ Args: { model: Approval[] } }> {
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
      await this.router.refresh()
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <h1>Approvals <small>in {{this.session.environment}}</small></h1>
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    {{#if this.rows.length}}
      <Input
        aria-label="Reason for the decision"
        placeholder="Reason for your decision"
        data-test-decision-reason
        @value={{this.reason}}
        @onValueChange={{this.setReason}}
      />
      <ul class="bd-approvals">
        {{#each this.rows as |row|}}
          <li data-test-approval={{row.approval.id}}>
            <p><strong>{{row.text}}</strong> <Badge @variant="secondary">{{row.approval.state}}</Badge></p>
            <p>Asked by {{row.approval.requestedBy}}: “{{row.approval.reason}}”</p>
            {{#if row.canDecide}}
              <Button data-test-approve {{on "click" (fn this.decide row.approval.id "approve")}}>Approve</Button>
              <Button @variant="outline" data-test-reject {{on "click" (fn this.decide row.approval.id "reject")}}>Reject</Button>
            {{else if row.own}}
              <p class="bd-empty">Another person must decide your request.</p>
            {{else}}
              <p class="bd-empty">You need the approver role to decide.</p>
            {{/if}}
          </li>
        {{/each}}
      </ul>
    {{else}}
      <p class="bd-empty" data-test-empty>No changes wait for an approval in {{this.session.environment}}.</p>
    {{/if}}
  </template>
}
