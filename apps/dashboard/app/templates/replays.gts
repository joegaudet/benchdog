import Component from '@glimmer/component'
import { hash } from '@ember/helper'
import { on } from '@ember/modifier'
import { LinkTo } from '@ember/routing'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { Input } from '@ember-joinery/ember'
import type { TOC } from '@ember/component/template-only'

import ListInspector from '../components/list-inspector.gts'
import ReplaySessions, { clock, sessionRows, time } from '../components/replay-sessions.gts'
import type { SessionRow } from '../components/replay-sessions.gts'
import Segmented from '../components/segmented.gts'
import type ReplaysController from '../controllers/replays.ts'
import type { ReplayListData } from '../services/api.ts'
import { concat } from '@ember/helper'
import PageToolbar from '../components/page-toolbar.gts'

/** The guide page of session replay. */
const GUIDE = 'https://ember-workbench.dev/benchdog/guide/observe/replay.md'

const SIGNALS = [
  { value: '', label: 'All' },
  { value: 'error', label: 'With errors' },
  { value: 'failed', label: 'Failed requests' },
  { value: 'rage', label: 'Rage clicks' },
  { value: 'dead', label: 'Dead clicks' },
]
const RANGES = [
  { value: '1', label: '24 hours' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
]
const MIN_DURATIONS = [
  { value: '', label: 'Any duration' },
  { value: '10000', label: '10 s or more' },
  { value: '30000', label: '30 s or more' },
  { value: '60000', label: '1 minute or more' },
  { value: '300000', label: '5 minutes or more' },
]
const eq = (a: unknown, b: unknown) => a === b
const inc = (n: number) => n + 1
const hasErrors = (r: SessionRow) => /\d+ errors?\b/.test(r.signals)

/** The Replays page (FR-14): the sessions with their page loads, with filters. */
class ReplaysView extends Component<{ Args: { model: ReplayListData; controller: ReplaysController } }> {
  @service declare router: RouterService

  get rows() {
    return sessionRows(this.args.model.replays)
  }

  /** The sessions and their page loads in list order, for J and K. */
  get flat() {
    return this.rows.flatMap(r => [r, ...(r.children ?? [])])
  }

  get ids() {
    return this.flat.map(r => r.id)
  }

  /** The row in the inspector: it has all the data of the pane (NFR-3). */
  get selected() {
    return this.flat.find(r => r.id === this.args.controller.sel)
  }

  /** Opens the replay of the selected row: the first page load of a session. */
  open = () => {
    const row = this.selected
    if (row) {
      void this.router.transitionTo('replay', row.replayId, {
        queryParams: { t: null, tab: null, row: null, at: null },
      })
    }
  }

  get rangeText() {
    return { '1': 'the last 24 hours', '7': 'the last 7 days', '30': 'the last 30 days' }[
      this.args.controller.days
    ] ?? 'the last 7 days'
  }

  get filtered() {
    const c = this.args.controller
    return Boolean(c.q || c.signal || c.min)
  }

  get matchText() {
    const n = this.args.model.sessions
    return `${this.rows.length} of ${n} session${n === 1 ? '' : 's'} match`
  }

  search = (event: Event) => this.args.controller.set('q', (event.target as HTMLInputElement).value)
  setSignal = (value: string) => this.args.controller.set('signal', value)
  setDays = (value: string) => this.args.controller.set('days', value)
  setMin = (event: Event) => this.args.controller.set('min', (event.target as HTMLSelectElement).value)

  <template>
    <ListInspector
      @label="Replay"
      @selected={{@controller.sel}}
      @ids={{this.ids}}
      @onSelect={{@controller.select}}
      @onClose={{@controller.close}}
      @onOpen={{this.open}}
    >
      <:list>
        <PageToolbar @title="Replays" @sub={{concat "sessions with a replay in " this.rangeText}} />
        <p class="bd-muted bd-page-note">A page records only with replay consent and a sample hit. It masks all text and inputs except the unmask list.</p>
        <section class="bd-card bd-replay-filters" aria-label="Filters">
          <Input type="search" placeholder="Person, URL or replay id" aria-label="Search replays" value={{@controller.q}} {{on "change" this.search}} />
          <Segmented aria-label="Signals" @value={{@controller.signal}} @options={{SIGNALS}} @onChange={{this.setSignal}} />
          <Segmented aria-label="Time range" @value={{@controller.days}} @options={{RANGES}} @onChange={{this.setDays}} />
          <label class="bd-inline-field">
            <span class="bd-visually-hidden">Minimum duration</span>
            <select aria-label="Minimum duration" class="bd-select" {{on "change" this.setMin}}>
              {{#each MIN_DURATIONS as |o|}}
                <option value={{o.value}} selected={{eq o.value @controller.min}}>{{o.label}}</option>
              {{/each}}
            </select>
          </label>
        </section>
        {{#if this.filtered}}
          <p class="bd-muted" role="status" data-test-match-count>{{this.matchText}}</p>
        {{/if}}
        {{#if this.rows.length}}
          <section class="bd-card">
            <ReplaySessions @replays={{@model.replays}} @selected={{@controller.sel}} @onSelect={{@controller.select}} />
          </section>
        {{else if this.filtered}}
          <p class="bd-muted" data-test-no-replays>No session matches the filters.</p>
        {{else}}
          <p class="bd-muted" data-test-no-replays>No replays in {{this.rangeText}}. <a href={{GUIDE}}>Read the Replay guide page</a> to record replays.</p>
        {{/if}}
      </:list>
      <:pane as |pane|>
        {{#let this.selected as |row|}}
          {{#if row}}
            <pane.Header>
              <pane.Title>{{if row.children "Session" "Replay"}} of <span class="bd-mono">{{row.person}}</span></pane.Title>
            </pane.Header>
            <pane.Body class="bd-inspector-body">
              <dl class="bd-kv" data-test-replay-info>
                <dt>Start</dt><dd>{{time row.start}}</dd>
                <dt>Duration</dt><dd>{{clock row.durationMs}}</dd>
                <dt>Entry URL</dt><dd class="bd-mono">{{row.entryUrl}}</dd>
                <dt>Device</dt><dd>{{row.device}}</dd>
                <dt>Signals</dt><dd data-test-replay-signals>{{if row.signals row.signals "None"}}</dd>
              </dl>
              {{#if row.children}}
                <h3>Page loads</h3>
                <ol data-test-page-loads>
                  {{#each row.children as |load i|}}
                    <li><LinkTo @route="replay" @model={{load.replayId}} @query={{hash t=null tab=null row=null at=null}}>Page load {{inc i}}</LinkTo></li>
                  {{/each}}
                </ol>
              {{/if}}
              <p class="bd-inspector-links">
                <LinkTo @route="replay" @model={{row.replayId}} @query={{hash t=null tab=null row=null at=null}} class="bd-button-link">Open the replay</LinkTo>
                {{#if (hasErrors row)}}
                  <LinkTo @route="replay" @model={{row.replayId}} @query={{hash tab="errors" t=null row=null at=null}}>Open the errors</LinkTo>
                {{/if}}
                <LinkTo @route="replay" @model={{row.replayId}} @query={{hash tab="network" t=null row=null at=null}}>Open the requests and traces</LinkTo>
              </p>
            </pane.Body>
          {{else}}
            <pane.Header><pane.Title>Replay</pane.Title></pane.Header>
            <pane.Body><p class="bd-muted" data-test-no-selection>This replay is not in the list.</p></pane.Body>
          {{/if}}
        {{/let}}
      </:pane>
    </ListInspector>
  </template>
}

const ReplaysPage: TOC<{ Args: { model: ReplayListData; controller: ReplaysController } }> = <template>
  <ReplaysView @model={{@model}} @controller={{@controller}} />
</template>

export default ReplaysPage
