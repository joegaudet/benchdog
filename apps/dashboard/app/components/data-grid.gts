import type { TOC } from '@ember/component/template-only'
import Component from '@glimmer/component'
import { cached } from '@glimmer/tracking'
import { htmlSafe } from '@ember/template'
import type { ComponentLike } from '@glint/template'
import {
  columnResizingFeature,
  columnSizingFeature,
  constructTable,
  createSortedRowModel,
  emberReactivityBindings,
  rowSortingFeature,
  sortFn_basic,
  tableFeatures,
} from '@ember-lattice/core'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridColumn, LatticeCellSignature } from '@ember-lattice/ember'

/** One column of a `<DataGrid>`. */
export interface DataColumn<T extends object> {
  /** The `data-column-id` of the cells. Tests find a column by it. */
  id: string
  header: string
  /** The value of the cell. The grid sorts on it, so give a number for a number. */
  value: (row: T) => string | number
  /** The text of the cell. Default: the value as text. */
  format?: (value: unknown) => string
  /** A component for the cell: a link or a pill. It gets `@row`, `@value` and `@column`. */
  cell?: ComponentLike<LatticeCellSignature>
  /** The text is code or an ID: it shows in the mono font. */
  mono?: boolean
  /** Numbers align at the end of the cell. */
  align?: 'start' | 'end'
  /** The share of the free width. Default: 1. */
  flex?: number
  /** The smallest width in px. On a phone the grid scrolls across. Default: 96. */
  minSize?: number
  /** `false` for a column with no order. Default: the column sorts. */
  sort?: boolean
}

interface Signature<T extends object> {
  Element: HTMLDivElement
  Args: {
    /** The accessible name of the grid. */
    label: string
    rows: readonly T[]
    columns: readonly DataColumn<T>[]
    /** The ID of a row. Default: its index. */
    rowId?: (row: T, index: number) => string
    /**
     * The most rows in view. A longer list scrolls in the grid, and the grid puts only the rows
     * in view in the DOM (the virtual rows of Lattice). Default: 12.
     */
    maxRows?: number
  }
}

/** The row height of the Lattice theme (`--lt-row-height`) at the default density. */
const ROW_PX = 32

const features = tableFeatures({
  coreReactivityFeature: emberReactivityBindings(),
  columnSizingFeature,
  columnResizingFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { basic: sortFn_basic },
})

const textOf = (column: GridColumn, value: unknown) =>
  column.columnDef.meta?.lattice?.format?.(value) ?? String(value ?? '')

/** A cell in the mono font, for code and IDs. */
const MonoCell: TOC<LatticeCellSignature> = <template>
  <span class="bd-mono">{{textOf @column @value}}</span>
</template>

/**
 * A data grid of the dashboard: a Lattice grid with the Joinery tokens. Each column sorts on a
 * click on its header, and resizes with a drag or the arrow keys on the edge of its header. The grid is as high as its rows, up to `@maxRows`; it shows more rows
 * with a scroll, and puts only the rows in view in the DOM.
 */
export default class DataGrid<T extends object> extends Component<Signature<T>> {
  /** A new table when the rows change, for example after a search or a refresh of the route. */
  @cached
  get table() {
    return constructTable({
      features,
      data: [...this.args.rows],
      getRowId: (row: T, index: number) => this.args.rowId?.(row, index) ?? String(index),
      columns: this.args.columns.map(c => ({
        id: c.id,
        header: c.header,
        accessorFn: (row: T) => c.value(row),
        flex: c.flex ?? 1,
        minSize: c.minSize ?? 96,
        enableSorting: c.sort ?? true,
        sortFn: 'basic' as const,
        // A first click sorts a number column from the lowest, as a text column.
        sortDescFirst: false,
        meta: {
          lattice: {
            ...(c.format ? { format: c.format } : {}),
            ...(c.align ? { align: c.align } : {}),
            ...(c.cell ? { cell: c.cell } : c.mono ? { cell: MonoCell, cellKind: 'cheap' as const } : {}),
          },
        },
      })),
    })
  }

  /** The height for the header row and the rows in view. */
  get style() {
    const rows = Math.max(1, Math.min(this.args.rows.length, this.args.maxRows ?? 12))
    return htmlSafe(`block-size: ${(rows + 1) * ROW_PX + 2}px`)
  }

  <template>
    <div class="bd-grid" style={{this.style}} ...attributes>
      <LatticeGrid @table={{this.table}} @label={{@label}} />
    </div>
  </template>
}
