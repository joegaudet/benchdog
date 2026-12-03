import type { TOC } from '@ember/component/template-only'
import type { AiModelUsage } from '@benchdog-ts/core'

const ms = (ns: number) => `${(ns / 1e6).toFixed(0)} ms`
const usd = (n: number) => `$${n.toFixed(4)}`

/** The AI spans for each provider and model: calls, errors, tokens, cost and mean latency. */
const AiUsage: TOC<{ Element: HTMLElement; Args: { models: AiModelUsage[] } }> = <template>
  <section class="bd-card" role="region" aria-label="AI models" ...attributes>
    <table class="bd-table" aria-label="AI models">
      <thead>
        <tr>
          <th scope="col">Model</th>
          <th scope="col">Calls</th>
          <th scope="col">Errors</th>
          <th scope="col">Input tokens</th>
          <th scope="col">Output tokens</th>
          <th scope="col">Cost</th>
          <th scope="col">Mean latency</th>
        </tr>
      </thead>
      <tbody>
        {{#each @models as |m|}}
          <tr>
            <td>{{m.provider}} <span class="bd-mono">{{m.model}}</span></td>
            <td>{{m.calls}}</td>
            <td>{{m.errors}}</td>
            <td>{{m.inputTokens}}</td>
            <td>{{m.outputTokens}}</td>
            <td>{{usd m.costUsd}}</td>
            <td>{{ms m.meanDurationNs}}</td>
          </tr>
        {{/each}}
      </tbody>
    </table>
  </section>
</template>

export default AiUsage
