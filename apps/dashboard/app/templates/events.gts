import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Alert } from '@ember-joinery/ember'
import type { EventCount, EventSchema, ObserveConfig, RejectCount } from '@benchdog-ts/core'

import EventsSummary, { eventRows } from '../components/events-summary.gts'
import JsonTree from '../components/json-tree.gts'
import ListInspector from '../components/list-inspector.gts'
import type EventsController from '../controllers/events.ts'

interface Model {
  observe: boolean
  counts: EventCount[]
  rejects: RejectCount[]
  config: ObserveConfig | null
}

const fileOf = (m: Model) => m.config?.events ?? null
const rowsOf = (m: Model) => eventRows(m.counts, fileOf(m))
const ids = (m: Model) => rowsOf(m).map(r => r.name)
const find = (m: Model, name: string) => rowsOf(m).find(r => r.name === name)
const schemaOf = (m: Model, name: string): EventSchema | undefined => {
  const events = fileOf(m)?.events
  return events && Object.hasOwn(events, name) ? events[name] : undefined
}
const rejectsOf = (m: Model, name: string) => m.rejects.filter(r => r.name === name)
const list = (items: string[] | undefined) => (items ?? []).join(', ')

/**
 * The events of the last 7 days, with the selected event in the inspector (the console workspace
 * PRD, FR-1 to FR-3): its count, what the events file says about it and its rejects. There is no
 * event page.
 */
const EventsPage: TOC<{ Args: { model: Model; controller: EventsController } }> = <template>
  <ListInspector
    @label="Event"
    @selected={{@controller.sel}}
    @ids={{ids @model}}
    @onSelect={{@controller.select}}
    @onClose={{@controller.close}}
  >
    <:list>
      <div class="bd-page-header">
        <div>
          <h1>Events</h1>
          <p class="bd-subtitle">The analytics events of the last 7 days.</p>
        </div>
        {{#if @model.config}}
          <LinkTo @route="events-schema" class="bd-button-link" data-test-upload-events>Upload the events file</LinkTo>
        {{/if}}
      </div>
      {{#if @model.observe}}
        <EventsSummary
          @counts={{@model.counts}}
          @rejects={{@model.rejects}}
          @events={{fileOf @model}}
          @selected={{@controller.sel}}
          @onSelect={{@controller.select}}
        />
      {{else}}
        <Alert data-test-no-observe as |a|>
          <a.Title>This backend does not have Benchdog Observe</a.Title>
          <a.Description>Give createAdminApi an observe store (see the guide, Observe).</a.Description>
        </Alert>
      {{/if}}
    </:list>
    <:pane as |pane|>
      {{#let (find @model @controller.sel) (schemaOf @model @controller.sel) as |event schema|}}
        {{#if event}}
          <pane.Header>
            <pane.Title class="bd-mono">{{event.name}}</pane.Title>
          </pane.Header>
          <pane.Body class="bd-inspector-body">
            <dl class="bd-kv" data-test-event-facts>
              <dt>Count</dt><dd>{{event.count}}</dd>
              <dt>Schema</dt><dd>{{event.schema}}</dd>
              {{#if schema.description}}
                <dt>Description</dt><dd>{{schema.description}}</dd>
              {{/if}}
              {{#if schema.required.length}}
                <dt>Required</dt><dd class="bd-mono">{{list schema.required}}</dd>
              {{/if}}
            </dl>
            {{#if schema}}
              <section data-test-event-schema aria-label="Schema in the events file">
                <JsonTree @value={{schema}} @name="schema" />
              </section>
            {{/if}}
            <h3 id="bd-event-rejects-title" class="bd-inspector-heading">Rejects of this event</h3>
            <section aria-labelledby="bd-event-rejects-title" data-test-event-rejects>
              {{#each (rejectsOf @model event.name) as |r|}}
                <p><span class="bd-mono">{{r.reason}}</span> {{r.count}}</p>
              {{else}}
                <p class="bd-muted">No rejected events.</p>
              {{/each}}
            </section>
          </pane.Body>
        {{else}}
          <pane.Header><pane.Title>Event</pane.Title></pane.Header>
          <pane.Body><p class="bd-muted" data-test-no-selection>This event is not in the list.</p></pane.Body>
        {{/if}}
      {{/let}}
    </:pane>
  </ListInspector>
</template>

export default EventsPage
