import type { TOC } from '@ember/component/template-only'
import { LinkTo } from '@ember/routing'
import { Badge } from '@ember-joinery/ember'
import type { Flag, FlagUsage } from '@benchdog-ts/core'

import FlagList, { ago } from '../components/flag-list.gts'
import ListInspector from '../components/list-inspector.gts'
import TargetingEditor from '../components/targeting-editor.gts'
import type IndexController from '../controllers/index.ts'
import { summarize, whoGetsIt } from '../summary.ts'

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
 * The flags, with the selected flag in the inspector (the console workspace PRD, FR-1 to FR-3).
 * The pane uses the data of the list (NFR-3). The flag page edits the flag.
 */
const FlagsPage: TOC<{ Args: { model: FlagsModel; controller: IndexController } }> = <template>
  <ListInspector
    @label="Flag"
    @selected={{@controller.sel}}
    @ids={{keys @model.flags}}
    @onSelect={{@controller.select}}
    @onClose={{@controller.close}}
    @onOpen={{@controller.open}}
  >
    <:list>
      <FlagList @model={{@model}} @selected={{@controller.sel}} @onSelect={{@controller.select}} />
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

export default FlagsPage
