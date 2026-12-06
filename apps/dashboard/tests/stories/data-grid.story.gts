import type { PlayContext } from '@jig-ts/harnessed'

import DataGrid from 'benchdog-dashboard/components/data-grid'
import type { DataColumn } from 'benchdog-dashboard/components/data-grid'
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

const columns: DataColumn<Deploy>[] = [
  { id: 'id', header: 'Deploy', value: d => d.id, mono: true, flex: 2 },
  { id: 'service', header: 'Service', value: d => d.service },
  {
    id: 'duration',
    header: 'Duration',
    value: d => d.durationMs,
    format: v => `${String(v)} ms`,
    align: 'end',
  },
]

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
  <section class="bd-card"><DataGrid @label="Deploys" @rows={{deploys}} @columns={{columns}} @rowId={{deployId}} /></section>
</template>
