import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Alert } from '@ember-joinery/ember'
import type { EventCount, ObserveConfig, RejectCount } from '@benchdog-ts/core'

import EventsSummary from '../components/events-summary.gts'
import PageToolbar from '../components/page-toolbar.gts'

interface Model {
  observe: boolean
  counts: EventCount[]
  rejects: RejectCount[]
  config: ObserveConfig | null
}

const EventsPage: TOC<{ Args: { model: Model } }> = <template>
  <PageToolbar @title="Events" @sub="analytics events of the last 7 days">
    {{#if @model.config}}
      <LinkTo @route="events-schema" class="bd-button-link" data-test-upload-events>Upload the events file</LinkTo>
    {{/if}}
  </PageToolbar>
  {{#if @model.observe}}
    <EventsSummary @counts={{@model.counts}} @rejects={{@model.rejects}} @events={{if @model.config @model.config.events null}} />
  {{else}}
    <Alert data-test-no-observe as |a|>
      <a.Title>This backend does not have Benchdog Observe</a.Title>
      <a.Description>Give createAdminApi an observe store (see the guide, Observe).</a.Description>
    </Alert>
  {{/if}}
</template>

export default EventsPage
