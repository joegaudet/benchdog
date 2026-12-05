import type { PlayContext } from '@jig-ts/harnessed'

import DataGrid from 'benchdog-dashboard/components/data-grid'
import { DataGridHarness } from '../harnesses/observe.ts'

interface Deploy {
  id: string
  service: string
  durationMs: number
}

const services = ['shop-web', 'shop-api', 'billing']

// 500 deploys: the grid shows 12 rows at a time, and puts only those (and a few more) in the DOM.
const deploys: Deploy[] = Array.from({ length: 500 }, (_, n) => ({
  id: `deploy-${String(n + 1).padStart(3, '0')}`,
  service: services[n % 3]!,
  durationMs: ((n * 37) % 500) + 20,
}))

const service = (d: Deploy) => d.service
const duration = (d: Deploy) => d.durationMs
const ms = (v: unknown) => `${String(v)} ms`
const deployId = (d: Deploy) => d.id

export const story = {
  name: 'Observe/Data grid',
  parameters: { order: 1 },
  harness: DataGridHarness,
  play: async ({ env }: PlayContext<DataGridHarness>) => {
    const grid = DataGridHarness.named(env, 'Deploys')
    await grid.rowCount().should.equal(500)
    await grid.renderedRowCount().should.be.below(40)
    await grid.cell(0, 'id').text().should.equal('deploy-001')
    await grid.sortBy('Duration')
    await grid.header('Duration').sort().should.equal('ascending')
    await grid.cell(0, 'duration').text().should.equal('20 ms')
    await grid.sortBy('Duration')
    await grid.cell(0, 'duration').text().should.equal('519 ms')
  },
}

export const template = <template>
  <section class="bd-card">
    <DataGrid @label="Deploys" @rows={{deploys}} @rowId={{deployId}} as |g|>
      <g.Column @id="id" @label="Deploy" @value={{deployId}} @sortable={{true}} @flex={{2}} @cellKind="cheap">
        <:cell as |c|><span class="bd-mono">{{c.text}}</span></:cell>
      </g.Column>
      <g.Column @id="service" @label="Service" @value={{service}} @sortable={{true}} />
      <g.Column @id="duration" @label="Duration" @value={{duration}} @format={{ms}} @sortable={{true}} @align="end" />
    </DataGrid>
  </section>
</template>
