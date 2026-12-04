import type { TOC } from '@ember/component/template-only'
import Component from '@glimmer/component'
import { cached } from '@glimmer/tracking'
import { htmlSafe } from '@ember/template'
import { on } from '@ember/modifier'
import { modifier } from 'ember-modifier'
import type { ComponentLike } from '@glint/template'
import {
  columnSizingFeature,
  constructTable,
  createExpandedRowModel,
  createSortedRowModel,
  emberReactivityBindings,
  rowExpandingFeature,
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
    /** Called with the id of a row on a click or on Enter in it. */
    onRowActivate?: (id: string) => void
    /**
     * The tone of a row: `current` (the row at the playhead of a replay), `past`, `future`
     * (after the playhead, grey) or `selected`. Each cell gets it as `data-tone`.
     */
    rowTone?: (row: T) => string | undefined
    /** The index of a row to keep in view. A new value scrolls the grid to it. */
    followIndex?: number | null
    /** Called when the user scrolls the grid. A scroll of `followIndex` does not call it. */
    onUserScroll?: () => void
    /**
     * The rows under a row (a tree). A row with rows under it gets a toggle in its first cell, and
     * opens to show them. Sorting sorts the top rows.
     */
    subRows?: (row: T) => readonly T[] | undefined
    /**
     * Fill the height of a flex column (an inspector panel, FR-17) in place of the height of
     * `maxRows`. The rows in view are the rows that fit.
     */
    fill?: boolean
  }
}

/** The row height of the Lattice theme (`--lt-row-height`) at the default density. */
const ROW_PX = 32

const features = tableFeatures({
  coreReactivityFeature: emberReactivityBindings(),
  columnSizingFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { basic: sortFn_basic },
})

/** The features of a grid with rows under rows (`@subRows`). */
const treeFeatures = tableFeatures({
  coreReactivityFeature: emberReactivityBindings(),
  columnSizingFeature,
  rowSortingFeature,
  rowExpandingFeature,
  sortedRowModel: createSortedRowModel(),
  expandedRowModel: createExpandedRowModel(),
  sortFns: { basic: sortFn_basic },
})

const textOf = (column: GridColumn, value: unknown) =>
  column.columnDef.meta?.lattice?.format?.(value) ?? String(value ?? '')

/** The grid of a column, so a cell can read the tone of its row. */
interface ToneMeta {
  grid?: { toneOf(row: unknown): string | undefined }
  inner?: ComponentLike<LatticeCellSignature>
}

/** A cell with the tone of its row (`data-tone`), around the cell of the column. */
class ToneCell extends Component<LatticeCellSignature> {
  get meta() {
    return (this.args.column.columnDef.meta as { bd?: ToneMeta } | undefined)?.bd ?? {}
  }

  get tone() {
    return this.meta.grid?.toneOf(this.args.row.original)
  }

  get inner() {
    return this.meta.inner
  }

  <template>
    <span class="bd-cell" data-tone={{this.tone}}>
      {{#if this.inner}}
        <this.inner @cell={{@cell}} @row={{@row}} @value={{@value}} @column={{@column}} @state={{@state}} />
      {{else}}
        {{textOf @column @value}}
      {{/if}}
    </span>
  </template>
}

/** A cell in the mono font, for code and IDs. */
const MonoCell: TOC<LatticeCellSignature> = <template>
  <span class="bd-mono">{{textOf @column @value}}</span>
</template>

/**
 * A data grid of the dashboard: a Lattice grid with the Joinery tokens. Each column sorts on a
 * click on its header. The grid is as high as its rows, up to `@maxRows`; it shows more rows
 * with a scroll, and puts only the rows in view in the DOM.
 */
export default class DataGrid<T extends object> extends Component<Signature<T>> {
  /** A new table when the rows change, for example after a search or a refresh of the route. */
  @cached
  get table() {
    const subRows = this.args.subRows
    return constructTable({
      // The tree features only for a tree: they give each row of the grid an `aria-level`.
      features: (subRows ? treeFeatures : features) as typeof features,
      ...(subRows ? { getSubRows: (row: T) => subRows(row) } : {}),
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
            ...(this.args.rowTone
              ? { cell: ToneCell }
              : c.cell
                ? { cell: c.cell }
                : c.mono
                  ? { cell: MonoCell, cellKind: 'cheap' as const }
                  : {}),
          },
          bd: { grid: this, inner: c.cell ?? (c.mono ? MonoCell : undefined) },
        },
      })),
    })
  }

  /** The height for the header row and the rows in view. */
  get style() {
    if (this.args.fill) return htmlSafe('')
    const rows = Math.max(1, Math.min(this.args.rows.length, this.args.maxRows ?? 12))
    return htmlSafe(`block-size: ${(rows + 1) * ROW_PX + 2}px`)
  }

  /** The tone of a row, for {@link ToneCell}. */
  toneOf(row: unknown): string | undefined {
    return this.args.rowTone?.(row as T)
  }

  /** A click on a row activates it. */
  click = (event: MouseEvent) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[role=row][data-row-id]')
    if (row?.closest('[role=rowgroup]') && row.dataset.rowId) this.args.onRowActivate?.(row.dataset.rowId)
  }

  activate = ({ row }: { row: { id: string } }) => this.args.onRowActivate?.(row.id)

  /**
   * Scrolls to `followIndex`, and tells the owner when the user scrolls. A grid that fills a panel
   * (FR-17) changes its height: the row stays in the middle, and the scroll that the new height
   * makes is not the user's.
   */
  follow = modifier((element: HTMLElement, [index]: [number | null | undefined]) => {
    const scroller = element.querySelector<HTMLElement>('.lt-scroller')
    if (!scroller) return
    let mine = -1
    let height = scroller.clientHeight
    const following = index !== null && index !== undefined && index >= 0
    const place = () => {
      if (!following) return
      const top = Math.max(0, (index + 1) * ROW_PX - scroller.clientHeight / 2)
      if (Math.abs(scroller.scrollTop - top) > 1) {
        mine = top
        scroller.scrollTop = top
      }
    }
    place()
    // A scroll in the two frames after a resize comes from the resize, not from the user.
    let resizing = 0
    const settle = () => {
      cancelAnimationFrame(resizing)
      resizing = requestAnimationFrame(() => (resizing = requestAnimationFrame(() => (resizing = 0))))
    }
    const resized = new ResizeObserver(() => {
      if (scroller.clientHeight === height) return
      height = scroller.clientHeight
      settle()
      place()
    })
    resized.observe(scroller)
    let lastTop = scroller.scrollTop
    const onScroll = () => {
      // A scroll across (a narrow panel) does not move the rows.
      if (scroller.scrollTop === lastTop) return
      lastTop = scroller.scrollTop
      if (resizing || scroller.clientHeight !== height) {
        height = scroller.clientHeight
        settle()
        place()
        return
      }
      if (mine >= 0 && Math.abs(scroller.scrollTop - mine) <= 2) return
      mine = -1
      this.args.onUserScroll?.()
    }
    // The scroll event of the first place() comes after this, so the listener waits a frame.
    const frame = requestAnimationFrame(() => scroller.addEventListener('scroll', onScroll))
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(resizing)
      resized.disconnect()
      scroller.removeEventListener('scroll', onScroll)
    }
  })

  <template>
    <div class="bd-grid" data-fill={{if @fill "true"}} style={{this.style}} {{on "click" this.click}} {{this.follow @followIndex}} ...attributes>
      <LatticeGrid @table={{this.table}} @label={{@label}} @onCellActivate={{this.activate}} />
    </div>
  </template>
}
