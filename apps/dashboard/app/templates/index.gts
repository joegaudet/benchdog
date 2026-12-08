import Component from '@glimmer/component'
import { service } from '@ember/service'
import { LinkTo } from '@ember/routing'
import { Badge, buttonClasses } from '@ember-joinery/ember'
import type { Flag, FlagUsage } from '@benchdog-ts/core'

import FlagList, { ago } from '../components/flag-list.gts'
import KeyHints, { LIST_KEYS } from '../components/key-hints.gts'
import ListInspector from '../components/list-inspector.gts'
import PageToolbar from '../components/page-toolbar.gts'
import QueryBar from '../components/query-bar.gts'
import TargetingEditor from '../components/targeting-editor.gts'
import type IndexController from '../controllers/index.ts'
import { summarize, whoGetsIt } from '../summary.ts'
import type SessionService from '../services/session.ts'

export interface FlagsModel {
  flags: Flag[]
  usage: Record<string, FlagUsage>
  segments: string[]
}

const keys = (flags: Flag[]) => flags.map(f => f.key)
const find = (flags: Flag[], key: string) => flags.find(f => f.key === key)
const usageOf = (usage: Record<string, FlagUsage>, key: string) => usage[key]
// The pane only reads the rules. The flag page saves them.
const noSave = () => Promise.resolve()

/**
 * The flags, with the selected flag in the inspector (the console workspace PRD, FR-1 to FR-3,
 * FR-12). The chips and the query filter the flags in the browser. The pane uses the data of the
 * list (NFR-3). The flag page edits the flag.
 */
export default class FlagsPage extends Component<{ Args: { model: FlagsModel; controller: IndexController } }> {
  @service declare session: SessionService

  get sub() {
    return `${this.args.model.flags.length} in ${this.session.environment}`
  }

  buttonClass = buttonClasses({})

  <template>
    <ListInspector
      @label="Flag"
      @selected={{@controller.sel}}
      @ids={{keys @controller.flags}}
      @onSelect={{@controller.select}}
      @onClose={{@controller.close}}
      @onOpen={{@controller.open}}
    >
      <:list>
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
          @query={{@controller.q}}
          @onQuery={{@controller.setQuery}}
          @chips={{@controller.chips}}
          @active={{@controller.chip}}
          @onChip={{@controller.setChip}}
          data-test-search
        />
        {{#if @controller.flags.length}}
          <FlagList @flags={{@controller.flags}} @usage={{@model.usage}} @selected={{@controller.sel}} @onSelect={{@controller.select}} />
        {{else}}
          <div class="bd-card bd-empty-state">
            <svg class="bd-empty-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 17V3m0 1h9l-1.5 3L13 10H4" /></svg>
            <p class="bd-empty" data-test-empty>
              {{#if @controller.q}}No flag matches "{{@controller.q}}".{{else if @controller.chip}}No flag is in this filter.{{else}}No flags in {{this.session.environment}} yet.{{/if}}
            </p>
            {{#if @controller.q}}
              <p class="bd-empty-hint">Try another key, tag or owner.</p>
            {{else if @controller.chip}}
              <p class="bd-empty-hint">Turn off the chip to see each flag.</p>
            {{else if this.session.canWrite}}
              <p class="bd-empty-hint">Create a flag, then turn it on for the people who need it.</p>
              <LinkTo @route="new-flag" class={{this.buttonClass}}>New flag</LinkTo>
            {{/if}}
          </div>
        {{/if}}
        <KeyHints @keys={{LIST_KEYS}} />
      </:list>
      <:pane as |pane|>
        {{#let (find @model.flags @controller.sel) as |flag|}}
          {{#if flag}}
            <pane.Header>
              <pane.Title><span class="bd-mono">{{flag.key}}</span></pane.Title>
            </pane.Header>
            <pane.Body class="bd-inspector-body">
              {{#let (summarize flag) (usageOf @model.usage flag.key) as |summary usage|}}
                <dl class="bd-kv">
                  <dt>State</dt><dd><span class="bd-state bd-state-{{summary.tone}}">{{summary.text}}</span></dd>
                  <dt>Type</dt><dd data-test-flag-type>{{if flag.type flag.type "boolean"}}</dd>
                  <dt>Owner</dt><dd data-test-flag-owner>{{flag.owner}}</dd>
                  <dt>Tags</dt><dd data-test-flag-tags>{{#each flag.tags as |tag|}}<Badge @variant="outline">{{tag}}</Badge> {{/each}}</dd>
                  <dt>Last used</dt>
                  <dd>
                    <span data-test-flag-last-used>{{ago usage.lastEvaluatedAt}}</span>
                    {{#if usage.stale}}<Badge @variant="outline" title={{usage.staleReason}}>Stale</Badge>{{/if}}
                  </dd>
                </dl>
              {{/let}}
              <h3 class="bd-eyebrow">Who gets it</h3>
              <ul class="bd-who-lines" data-test-flag-who>
                {{#each (whoGetsIt flag) as |line|}}
                  <li class={{if line.muted "bd-muted"}}><strong>{{line.lead}}</strong> {{line.text}}</li>
                {{/each}}
              </ul>
              <TargetingEditor @flag={{flag}} @segments={{@model.segments}} @readonly={{true}} @onSave={{noSave}} />
              <LinkTo @route="flag" @model={{flag.key}} class="bd-button-link">Open the flag page</LinkTo>
            </pane.Body>
          {{else}}
            <pane.Header><pane.Title>Flag</pane.Title></pane.Header>
            <pane.Body><p class="bd-muted" data-test-no-selection>This flag is not in the list.</p></pane.Body>
          {{/if}}
        {{/let}}
      </:pane>
    </ListInspector>
  </template>
}
