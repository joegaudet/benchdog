import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { service } from '@ember/service'
import { on } from '@ember/modifier'
import { LinkTo } from '@ember/routing'
import { Form } from '@ember-formwright/ember'
import { Alert, Button } from '@ember-joinery/ember'
import type { SubjectExport } from '@benchdog-ts/core'

import ListInspector from '../components/list-inspector.gts'
import PageToolbar from '../components/page-toolbar.gts'
import type SubjectsController from '../controllers/subjects.ts'
import { SubjectRequest, validateSubjectDelete, validateSubjectExport } from '../observe.ts'
import type ApiService from '../services/api.ts'
import type SessionService from '../services/session.ts'

const eq = (a: unknown, b: unknown) => a === b
const NO_IDS: string[] = []

/**
 * GDPR and CCPA requests for one person, as the A-T3 board shows them: New export and New
 * deletion open their form in the inspector. A deletion needs the person id typed again. The
 * subject is an actor id or an anonymous id. An alias links the two.
 */
export default class SubjectsPage extends Component<{ Args: { controller: SubjectsController } }> {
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
      this.deleteModel = new SubjectRequest()
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e)
    }
  }

  <template>
    <ListInspector
      @label={{if (eq @controller.sel "delete") "New deletion" "New export"}}
      @selected={{@controller.sel}}
      @ids={{NO_IDS}}
      @onSelect={{@controller.select}}
      @onClose={{@controller.close}}
    >
      <:list>
        <PageToolbar @title="Data requests" @sub="export or delete the data of one person (GDPR, CCPA) · admin role">
          <Button @variant="outline" @size="sm" aria-pressed={{if (eq @controller.sel "export") "true" "false"}} {{on "click" @controller.newExport}}>New export</Button>
          <Button @size="sm" aria-pressed={{if (eq @controller.sel "delete") "true" "false"}} {{on "click" @controller.newDeletion}}>New deletion</Button>
        </PageToolbar>
        {{#if this.deleted}}
          <Alert class="bd-trust-chain" data-test-deleted as |a|><a.Description>The data of {{this.deleted}} is deleted.</a.Description></Alert>
        {{/if}}
        <p class="bd-muted bd-trust-small bd-trust-chain" data-test-requests-note>
          Each deletion writes an entry in the audit log. Use New export or New deletion for one person.
          <LinkTo @route="audit">Open the audit log</LinkTo>
        </p>
      </:list>
      <:pane as |pane Header|>
        {{#if (eq @controller.sel "delete")}}
          <Header @title="Delete the data of one person" />
          <pane.Body class="bd-inspector-body bd-trust-inspector">
            {{#if this.error}}
              <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
            {{/if}}
            <div class="bd-trust-box bd-trust-alert" data-test-delete-warning>
              <b class="bd-trust-small">You cannot undo a deletion.</b>
              <p class="bd-trust-small">The events, logs, spans, aliases and consent choices of this person are deleted in {{this.session.environment}}.</p>
            </div>
            <Form @model={{this.deleteModel}} @name="subject-delete" @validator={{validateSubjectDelete}} @onSubmit={{this.doDelete}} class="bd-trust-form" as |f|>
              <f.Field @for="subject" @label="Person to delete" @placeholder="user:42" />
              <f.Field @for="reason" @control="textarea" @label="Reason" />
              <f.Field @for="confirm" @label="Type the person id to confirm" @placeholder={{this.deleteModel.subject}} />
              <div class="bd-trust-actions">
                <f.Submit class="bd-trust-danger">Delete the data</f.Submit>
                <Button type="button" @variant="outline" {{on "click" @controller.close}}>Cancel</Button>
              </div>
            </Form>
          </pane.Body>
        {{else}}
          <Header @title="Export the data of one person" />
          <pane.Body class="bd-inspector-body bd-trust-inspector">
            {{#if this.error}}
              <Alert @variant="destructive" data-test-error as |a|><a.Description>{{this.error}}</a.Description></Alert>
            {{/if}}
            <Form @model={{this.exportModel}} @name="subject-export" @validator={{validateSubjectExport}} @onSubmit={{this.doExport}} class="bd-trust-form" as |f|>
              <f.Field @for="subject" @label="Person to export" @placeholder="user:42" />
              <f.Submit>Export</f.Submit>
            </Form>
            {{#if this.found}}
              <p data-test-export-summary>{{this.summary}}</p>
              <pre class="bd-trust-rule" data-test-export>{{this.exportText}}</pre>
            {{/if}}
          </pane.Body>
        {{/if}}
      </:pane>
    </ListInspector>
  </template>
}
