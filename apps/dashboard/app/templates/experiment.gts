import type { TOC } from '@ember/component/template-only'
import type { Experiment } from '@benchdog-ts/core'

import ExperimentResults from '../components/experiment-results.gts'
import type { ExperimentResults as Results } from '../services/api.ts'

const ExperimentPage: TOC<{ Args: { model: { experiment: Experiment; results: Results } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1 class="bd-mono">{{@model.experiment.key}}</h1>
      <p class="bd-subtitle">The flag {{@model.experiment.flag}}: {{@model.experiment.control}} against the treatments. Status: {{@model.experiment.status}}.</p>
      {{#if @model.experiment.stoppedReason}}
        <p data-test-stopped>{{@model.experiment.stoppedReason}}</p>
      {{/if}}
    </div>
  </div>
  <ExperimentResults @results={{@model.results}} />
</template>

export default ExperimentPage
