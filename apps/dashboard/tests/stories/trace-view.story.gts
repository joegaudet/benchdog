import type { PlayContext } from '@jig-ts/harnessed'

import ServiceLegend from 'benchdog-dashboard/components/service-legend'
import SpanPanel from 'benchdog-dashboard/components/span-panel'
import TraceHeader from 'benchdog-dashboard/components/trace-header'
import { DEMO_TRACE_ID, demoSpanId, demoTraceLogs, demoTraceSpans } from 'benchdog-dashboard/demo-trace'
import { TraceModel } from 'benchdog-dashboard/trace-model'
import { TraceViewHarness } from '../harnesses/trace.ts'

const trace = new TraceModel(demoTraceSpans())
const logs = demoTraceLogs()
const charge = trace.node(demoSpanId('a9'))!

export const story = {
  name: 'Observe/Trace view',
  parameters: { order: 10 },
  harness: TraceViewHarness,
  play: async ({ env }: PlayContext<TraceViewHarness>) => {
    const view = new TraceViewHarness(env)
    await view.title().should.equal('POST /orders')
    await view.legend().should.have.length(6)
    await view.panel().name().should.equal('PaymentService.charge')
    await view.panel().open('Attributes')
    await view.panel().attributeGroups().should.have.length(2)
    await view.panel().open('Overview')
    await view.panel().sections().should.eql(['Code origin', 'Exception', 'Logs of this span', 'Attributes'])
  },
}

export const template = <template>
  <section class="bd-trace-page" aria-label="Trace">
    <TraceHeader @trace={{trace}} @traceId={{DEMO_TRACE_ID}} @replayId="" @anchor={{undefined}} @selectedName="" />
    <div class="bd-trace">
      <div class="bd-trace-main"><ServiceLegend @services={{trace.services}} /></div>
      <SpanPanel @node={{charge}} @logs={{logs}} @replayId="" />
    </div>
  </section>
</template>
