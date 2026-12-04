import type { TOC } from '@ember/component/template-only'
import type { AiModelUsage } from '@benchdog-ts/core'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'

import DataGrid from './data-grid.gts'
import type { DataColumn } from './data-grid.gts'

const ms = (ns: unknown) => `${(Number(ns) / 1e6).toFixed(0)} ms`
const usd = (n: unknown) => `$${Number(n).toFixed(4)}`
const usage = (row: GridRow) => row.original as AiModelUsage

/** The provider, and the model in the mono font. */
const ModelCell: TOC<LatticeCellSignature> = <template>
  {{#let (usage @row) as |m|}}<span>{{m.provider}} <span class="bd-mono">{{m.model}}</span></span>{{/let}}
</template>

const columns: DataColumn<AiModelUsage>[] = [
  { id: 'model', header: 'Model', value: m => `${m.provider} ${m.model}`, cell: ModelCell, flex: 2, minSize: 160 },
  { id: 'calls', header: 'Calls', value: m => m.calls, align: 'end' },
  { id: 'errors', header: 'Errors', value: m => m.errors, align: 'end' },
  { id: 'input', header: 'Input tokens', value: m => m.inputTokens, align: 'end', minSize: 112 },
  { id: 'output', header: 'Output tokens', value: m => m.outputTokens, align: 'end', minSize: 120 },
  { id: 'cost', header: 'Cost', value: m => m.costUsd, format: usd, align: 'end' },
  { id: 'latency', header: 'Mean latency', value: m => m.meanDurationNs, format: ms, align: 'end', minSize: 112 },
]

/** The AI spans for each provider and model: calls, errors, tokens, cost and mean latency. */
const AiUsage: TOC<{ Element: HTMLElement; Args: { models: AiModelUsage[] } }> = <template>
  <section class="bd-card" role="region" aria-label="AI models" ...attributes>
    <DataGrid @label="AI models" @rows={{@models}} @columns={{columns}} @rowId={{modelId}} />
  </section>
</template>

function modelId(m: AiModelUsage) {
  return `${m.provider}/${m.model}`
}

export default AiUsage
