import type { TOC } from '@ember/component/template-only'
import type { LogRecord } from '@benchdog-ts/core'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'

import type { DataColumn } from './data-grid.gts'

const record = (row: GridRow) => row.original as LogRecord

/** The level name (`severityText`) of a log. */
const LevelCell: TOC<LatticeCellSignature> = <template>{{#let (record @row) as |l|}}{{l.severityText}}{{/let}}</template>

/** The level of a log: it shows the name, and sorts on the OTel severity number (ERROR after WARN). */
export const levelColumn: DataColumn<LogRecord> = {
  id: 'level',
  header: 'Level',
  value: l => l.severityNumber,
  cell: LevelCell,
  minSize: 80,
}
