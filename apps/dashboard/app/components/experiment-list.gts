import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import type { TOC } from '@ember/component/template-only'
import type { Experiment } from '@benchdog-ts/core'

import DataGrid from './data-grid.gts'

const flag = (e: Experiment) => e.flag
const primary = (e: Experiment) => e.primary.id
const status = (e: Experiment) => e.status
const experimentKey = (e: Experiment) => e.key

/**
 * The experiments: the key (a link that selects it), the flag, the primary metric and the
 * status. The Experiments page and the New experiment page show it.
 */
const ExperimentList: TOC<{
  Element: HTMLElement
  Args: {
    experiments: Experiment[]
    /** The key of the experiment in the inspector, or `''`. */
    selected?: string
    onSelect?: (key: string) => void
  }
}> = <template>
  <section class="bd-card" role="region" aria-label="Experiments" ...attributes>
    <DataGrid
      @label="Experiments"
      @rows={{@experiments}}
      @rowId={{experimentKey}}
      @onRowActivate={{@onSelect}}
      @rowTone={{toneOf @selected}}
      as |g|
    >
      {{! The key: a link that selects the experiment (FR-1, FR-2 of the console PRD). }}
      <g.Column @id="experiment" @label="Experiment" @value={{experimentKey}} @sortable={{true}} @flex={{2}} @minSize={{176}}>
        <:cell as |c|><LinkTo @route="experiments" @query={{hash sel=c.data.key}} class="bd-mono">{{c.data.key}}</LinkTo></:cell>
      </g.Column>
      <g.Column @id="flag" @label="Flag" @value={{flag}} @sortable={{true}} @flex={{2}} @minSize={{144}} @cellKind="cheap">
        <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
      </g.Column>
      <g.Column @id="primary" @label="Primary metric" @value={{primary}} @sortable={{true}} @flex={{2}} @minSize={{144}} @cellKind="cheap">
        <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
      </g.Column>
      <g.Column @id="status" @label="Status" @value={{status}} @sortable={{true}} />
    </DataGrid>
  </section>
</template>

/** `selected` for the row of the experiment in the inspector. */
const toneOf = (selected: string | undefined) => (e: Experiment) =>
  selected && e.key === selected ? 'selected' : undefined

export default ExperimentList
