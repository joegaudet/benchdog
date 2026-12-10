import type { TOC } from '@ember/component/template-only'
import { Alert } from '@ember-joinery/ember'

import GuardHealth from '../components/guard-health.gts'
import type { GuardWithHealth } from '../services/api.ts'

const HealthPage: TOC<{ Args: { model: { guards: GuardWithHealth[]; kept: boolean } } }> = <template>
  <div class="bd-page-header">
    <div>
      <h1>Health</h1>
      <p class="bd-subtitle">The guards of each rollout. A breach halts the rollout or rolls it back one step.</p>
    </div>
  </div>
  {{#if @model.kept}}
    <GuardHealth @guards={{@model.guards}} />
  {{else}}
    <Alert data-test-no-metrics as |a|>
      <a.Title>This backend does not keep metrics</a.Title>
      <a.Description>Give createAdminApi a metrics store (see the guide, Guarded rollouts).</a.Description>
    </Alert>
  {{/if}}
</template>

export default HealthPage
