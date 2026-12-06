import type { TOC } from '@ember/component/template-only'
import { htmlSafe } from '@ember/template'

import type { ServiceTime } from '../trace-model.ts'

const barStyle = (s: ServiceTime) => htmlSafe(`--c:${s.color};flex-grow:${Math.max(s.execMs, 0.001)}`)
const keyStyle = (s: ServiceTime) => htmlSafe(`--c:${s.color}`)

/**
 * The service legend of a trace (FR-1): the exec time of each service as a stacked bar, and a key
 * with the percent of each service, the most exec time first. Each service has its colour.
 */
const ServiceLegend: TOC<{ Element: HTMLElement; Args: { services: ServiceTime[] } }> = <template>
  <section class="bd-legend" aria-label="Exec time by service" ...attributes>
    <div class="bd-legend-bar" aria-hidden="true">
      {{#each @services as |s|}}<span style={{barStyle s}}></span>{{/each}}
    </div>
    <ul class="bd-legend-keys">
      {{#each @services as |s|}}
        <li class="bd-svc" style={{keyStyle s}} data-test-legend-key><i aria-hidden="true"></i>{{s.service}} <b>{{s.percent}}%</b></li>
      {{/each}}
    </ul>
  </section>
</template>

export default ServiceLegend
