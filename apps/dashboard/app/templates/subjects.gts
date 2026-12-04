import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { Form } from '@ember-formwright/ember'
import { Alert } from '@ember-joinery/ember'
import type { SubjectExport } from '@benchdog-ts/core'

import { SubjectRequest, validateSubjectDelete, validateSubjectExport } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

/**
 * GDPR and CCPA requests for one person: export all that Observe keeps, or delete it. The
 * subject is an actor id or an anonymous id. An alias links the two.
 */
export default class SubjectsPage extends Component {
  @service declare api: ApiService
  @service declare session: SessionService
  @tracked error = ''
  @tracked found: SubjectExport | null = null
  @tracked deleted = ''
  exportModel = new SubjectRequest()
  deleteModel = new SubjectRequest()

  get exportText(): string {
    return this.found ? JSON.stringify(this.found, null, 2) : ''
  }

  get summary(): string {
    const f = this.found
    if (!f) return ''
    return `${f.ids.join(', ')}: ${f.events.length} events, ${f.consent.length} consent choices, ${f.aliases.length} aliases`
  }

  doExport = async (m: SubjectRequest) => {
    this.error = ''
    try {
      this.found = await this.api.exportSubject(this.session.environment, m.subject.trim())
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  doDelete = async (m: SubjectRequest) => {
    this.error = ''
    this.deleted = ''
    try {
      await this.api.deleteSubject(this.session.environment, m.subject.trim(), m.reason)
      this.deleted = m.subject.trim()
      this.found = null
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <div class="bd-page-header">
      <div>
        <h1>Data requests</h1>
        <p class="bd-subtitle">Export or delete the data of one person in {{this.session.environment}} (GDPR and CCPA requests). You need the admin role.</p>
      </div>
    </div>
    {{#if this.error}}
      <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
    {{/if}}
    <section class="bd-card bd-card-padded bd-narrow" aria-label="Export">
      <h2>Export</h2>
      <Form @model={{this.exportModel}} @name="subject-export" @validator={{validateSubjectExport}} @onSubmit={{this.doExport}} as |f|>
        <f.Field @for="subject" @label="Person to export" @placeholder="user:42" />
        <f.Submit>Export</f.Submit>
      </Form>
      {{#if this.found}}
        <p data-test-export-summary>{{this.summary}}</p>
        <pre class="bd-mono" data-test-export>{{this.exportText}}</pre>
      {{/if}}
    </section>
    <section class="bd-card bd-card-padded bd-narrow" aria-label="Delete">
      <h2>Delete</h2>
      <Form @model={{this.deleteModel}} @name="subject-delete" @validator={{validateSubjectDelete}} @onSubmit={{this.doDelete}} as |f|>
        <f.Field @for="subject" @label="Person to delete" @placeholder="user:42" @hint="It deletes the events, logs, spans, aliases and consent choices. It cannot be undone." />
        <f.Field @for="reason" @label="Reason" />
        <f.Submit>Delete the data</f.Submit>
      </Form>
      {{#if this.deleted}}
        <Alert data-test-deleted as |a|><a.Description>The data of {{this.deleted}} is deleted.</a.Description></Alert>
      {{/if}}
    </section>
  </template>
}
