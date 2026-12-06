import {
  ComponentHarness,
  Harness,
  configure,
  frame,
  label,
  role,
  testId,
  text,
} from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { GridHarness } from '@ember-lattice/test-support'

// The dashboard uses `data-test-*` attributes, as Formwright does (`data-test-fw-error`).
configure({ testIdAttribute: 'data-test-*' })

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

type HarnessClass = abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown
const host = (selector: Selector) => (Class: HarnessClass) =>
  Harness({ host: selector })(Class, undefined as never)

/** One redaction rule as the rows give it. */
export interface RuleRowValues {
  id?: string
  kind?: 'keys' | 'detect' | 'pattern'
  value?: string
  action?: 'drop' | 'mask' | 'hash'
}

/** `<RedactRulesControl>`: a group named "Redaction rules", with one list item for each rule. */
export class RedactRulesHarness extends ComponentHarness {
  private row(n: number) {
    return {
      id: this.elementBy(label(`Id of rule ${n}`)),
      kind: this.elementBy(label(`Matcher of rule ${n}`)),
      value: this.elementBy(label(`Value of rule ${n}`)),
      action: this.elementBy(label(`Action of rule ${n}`)),
    }
  }

  /** Each rule as `<id> <matcher> <value> <action>`. */
  async rules(): Promise<string[]> {
    const count = await this.elementBy(role('listitem')).count()
    const rules: string[] = []
    for (let n = 1; n <= count; n++) {
      const row = this.row(n)
      const [id, kind, value, action] = await Promise.all([
        row.id.inputValue(),
        row.kind.inputValue(),
        row.value.inputValue(),
        row.action.inputValue(),
      ])
      rules.push(`${id} ${kind} ${value} ${action}`)
    }
    return rules
  }

  /** Adds a rule at the end. */
  async add(): Promise<void> {
    await this.elementBy(role('button', { name: 'Add a rule' })).click()
  }

  /** Sets the fields of rule `n` (from 1). */
  async set(n: number, values: RuleRowValues): Promise<void> {
    const row = this.row(n)
    if (values.id !== undefined) await row.id.fill(values.id)
    if (values.kind !== undefined) await row.kind.selectOption(values.kind)
    if (values.value !== undefined) await row.value.fill(values.value)
    if (values.action !== undefined) await row.action.selectOption(values.action)
  }

  async remove(n: number): Promise<void> {
    await this.elementBy(role('button', { name: `Remove rule ${n}` })).click()
  }
}
host(role('group', { name: 'Redaction rules' }))(RedactRulesHarness)

/**
 * A Lattice grid of the dashboard (`<DataGrid>`). It reads through `GridHarness` of
 * `@ember-lattice/test-support`, so a test reads the grid as a user does: by the ARIA roles.
 */
export class DataGridHarness extends GridHarness {
  /**
   * The text of each data row, with the cells joined by a space and no empty cells. The grid
   * puts only the rows in view in the DOM, so this scrolls to each row that is not there.
   */
  async rowTexts(): Promise<string[]> {
    const ids = await this.columnIds()
    const count = await this.rowCount()
    const header = await this.headerRowCount()
    const texts: string[] = []
    for (let row = 0; row < count; row++) {
      if (!(await this.renderedRowIndexes()).includes(row + header + 1)) await this.scrollToRow(row)
      const cells = await Promise.all(ids.map(id => this.cell(row, id).text()))
      texts.push(squash(cells.join(' ')))
    }
    return texts
  }

  /** The text of each cell of one column, from the first row to the last. */
  async column(id: string): Promise<string[]> {
    const count = await this.rowCount()
    const header = await this.headerRowCount()
    const texts: string[] = []
    for (let row = 0; row < count; row++) {
      if (!(await this.renderedRowIndexes()).includes(row + header + 1)) await this.scrollToRow(row)
      texts.push(squash(await this.cell(row, id).text()))
    }
    return texts
  }

  /** Clicks a column header: the first click sorts it, the next click turns the order. */
  async sortBy(header: string): Promise<void> {
    await this.header(header).toggleSort()
  }

  /** The number of data rows in the DOM. The grid renders only the rows in view. */
  async renderedRowCount(): Promise<number> {
    return (await this.renderedRowIndexes()).length
  }
}

/** A harness of a part that has one or more `<DataGrid>`s. */
abstract class GridHostHarness extends ComponentHarness {
  /** The grid with this accessible name, in this part. */
  grid(name: string): DataGridHarness {
    return DataGridHarness.named(this._env, name, this._scope)
  }

  /** The text of each row of a grid, or `[]` when the part has no grid with the name. */
  protected async gridRows(name: string): Promise<string[]> {
    if ((await this.elementBy(role('grid', { name })).count()) === 0) return []
    return this.grid(name).rowTexts()
  }
}

/** `<EventsSummary>`: a region named "Event summary", with a table of events and of rejects. */
export class EventsSummaryHarness extends GridHostHarness {
  /** Each event as `<name> <count> <schema>`. No grid (the empty state) gives `[]`. */
  async events(): Promise<string[]> {
    return this.gridRows('Events')
  }

  /** Each rejected event as `<name> <reason> <count>`. */
  async rejects(): Promise<string[]> {
    return this.gridRows('Rejected events')
  }
}
host(role('region', { name: 'Event summary' }))(EventsSummaryHarness)

/** The page that the app shows: the `main` element. */
export class DashboardPageHarness extends GridHostHarness {
  async heading(): Promise<string> {
    return this.elementBy(role('heading', { level: 1 })).text()
  }

  /** The error messages of the form fields. */
  async fieldErrors(): Promise<string[]> {
    return this.elementBy(testId('fw-error')).texts()
  }

  /** The text of the error alert of a failed request, or `''`. */
  async requestError(): Promise<string> {
    const alert = this.elementBy(testId('error'))
    return (await alert.count()) ? (await alert.text()).trim() : ''
  }

  async fill(fieldLabel: string, value: string): Promise<void> {
    await this.elementBy(label(fieldLabel)).fill(value)
  }

  async select(fieldLabel: string, value: string): Promise<void> {
    await this.elementBy(label(fieldLabel)).selectOption(value)
  }

  /** The text of an element with a `data-test-<id>` attribute, or `''`. */
  async textOf(id: string): Promise<string> {
    const element = this.elementBy(testId(id))
    return (await element.count()) ? (await element.text()).trim() : ''
  }

  async submit(name: string): Promise<void> {
    await this.elementBy(role('button', { name })).click()
  }

  async hasText(value: string): Promise<boolean> {
    return (await this.elementBy(testId(value)).count()) > 0
  }

  rules(): RedactRulesHarness {
    return this.childHarness(RedactRulesHarness)
  }

  events(): EventsSummaryHarness {
    return this.childHarness(EventsSummaryHarness)
  }

  metrics(): MetricRowsHarness {
    return this.childHarness(MetricRowsHarness)
  }

  results(): ExperimentResultsHarness {
    return this.childHarness(ExperimentResultsHarness)
  }

  waterfall(): TraceWaterfallHarness {
    return this.childHarness(TraceWaterfallHarness)
  }

  conditions(): AlertConditionsHarness {
    return this.childHarness(AlertConditionsHarness)
  }

  player(): ReplayPlayerHarness {
    return this.childHarness(ReplayPlayerHarness)
  }

  aiUsage(): AiUsageHarness {
    return this.childHarness(AiUsageHarness)
  }

  issues(): IssueListHarness {
    return this.childHarness(IssueListHarness)
  }

  /** The error event of the issue page (the page has one in these tests). */
  issueEvent(): IssueEventHarness {
    return this.childHarness(IssueEventHarness)
  }

  /** Each row of a grid with an accessible name, with ISO times as `<time>`. */
  async tableRows(name: string): Promise<string[]> {
    return (await this.grid(name).rowTexts()).map(row =>
      row.replace(/\d{4}-\d{2}-\d{2}[T ][0-9:.]+Z?/g, '<time>'),
    )
  }

  async follow(linkText: string | RegExp): Promise<void> {
    await this.elementBy(role('link', { name: linkText })).click()
  }

  async check(fieldLabel: string, on: boolean): Promise<void> {
    const box = this.elementBy(label(fieldLabel))
    if (on) await box.check()
    else await box.uncheck()
  }
}
host(role('main'))(DashboardPageHarness)

/** One metric as the rows give it. */
export interface MetricRowValues {
  id?: string
  event?: string
  aggregate?: 'count' | 'sum' | 'conversion'
  property?: string
  windowDays?: string
  direction?: 'increase' | 'decrease'
}

/** `<MetricRowsControl>`: a group named "Metrics", with one list item for each metric. */
export class MetricRowsHarness extends ComponentHarness {
  /** Each metric as `<role> <id> <event> <aggregate> <window> <direction>`. */
  async metrics(): Promise<string[]> {
    const count = await this.elementBy(role('listitem')).count()
    const rows: string[] = []
    for (let n = 1; n <= count; n++) {
      const values = await Promise.all(
        ['Id', 'Event', 'Aggregate', 'Direction'].map(f =>
          this.elementBy(label(`${f} of metric ${n}`)).inputValue(),
        ),
      )
      const days = await this.elementBy(label(`Window of metric ${n} in days`)).inputValue()
      rows.push(
        `${n === 1 ? 'primary' : 'guardrail'} ${values[0]} ${values[1]} ${values[2]} ${days} ${values[3]}`,
      )
    }
    return rows
  }

  async addGuardrail(): Promise<void> {
    await this.elementBy(role('button', { name: 'Add a guardrail' })).click()
  }

  /** Sets the fields of metric `n` (from 1). */
  async set(n: number, values: MetricRowValues): Promise<void> {
    const field = (name: string) => this.elementBy(label(`${name} of metric ${n}`))
    if (values.id !== undefined) await field('Id').fill(values.id)
    if (values.event !== undefined) await field('Event').fill(values.event)
    if (values.aggregate !== undefined) await field('Aggregate').selectOption(values.aggregate)
    if (values.property !== undefined) await field('Property').fill(values.property)
    if (values.windowDays !== undefined) {
      await this.elementBy(label(`Window of metric ${n} in days`)).fill(values.windowDays)
    }
    if (values.direction !== undefined) await field('Direction').selectOption(values.direction)
  }

  async remove(n: number): Promise<void> {
    await this.elementBy(role('button', { name: `Remove metric ${n}` })).click()
  }
}
host(role('group', { name: 'Metrics' }))(MetricRowsHarness)

/** `<ExperimentResults>`: a region named "Experiment results". */
export class ExperimentResultsHarness extends GridHostHarness {
  /** Each row: the cells joined by a space, with no empty cells. */
  async rows(): Promise<string[]> {
    return this.grid('Metrics').rowTexts()
  }

  async units(): Promise<string> {
    return (await this.elementBy(text(/^Units:/)).text()).trim()
  }

  async hasMismatch(): Promise<boolean> {
    return (await this.elementBy(text('Sample ratio mismatch')).count()) > 0
  }
}
host(role('region', { name: 'Experiment results' }))(ExperimentResultsHarness)

/** `<IssueList>`: a region named "Issues", with a table of issues. */
export class IssueListHarness extends GridHostHarness {
  /** Each issue row as its text, with the time of the last event as `<time>`. */
  async rows(): Promise<string[]> {
    return (await this.grid('Issues').rowTexts()).map(row =>
      row.replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/, '<time>'),
    )
  }

  async open(type: string): Promise<void> {
    await this.elementBy(role('link', { name: new RegExp(`^${type} `) })).click()
  }
}
host(role('region', { name: 'Issues' }))(IssueListHarness)

/** `<IssueEventView>`: an article named "Error event". */
export class IssueEventHarness extends GridHostHarness {
  async stack(): Promise<string[]> {
    return (await this.elementBy(label('Stack trace')).text()).split('\n')
  }

  async breadcrumbs(): Promise<string[]> {
    const items = this.elementBy(role('listitem'))
    return (await items.count()) ? items.texts() : []
  }

  /** Each span of the trace as its row text. */
  async spans(): Promise<string[]> {
    return this.gridRows('Trace')
  }

  /** Each log of the trace as its row text, with no time. */
  async logs(): Promise<string[]> {
    return (await this.gridRows('Logs')).map(r => r.replace(/^\d{2}:\d{2}:\d{2}\.\d{3} /, ''))
  }

  async hasNoTrace(): Promise<boolean> {
    return (await this.elementBy(testId('no-trace')).count()) > 0
  }
}
host(role('article', { name: 'Error event' }))(IssueEventHarness)

/** `<TraceWaterfall>`: a region named "Trace waterfall", with one list item for each span. */
export class TraceWaterfallHarness extends ComponentHarness {
  /**
   * Each span as `<depth dots><name> <service> <duration>` and, for an AI span, the model,
   * the tokens and the cost.
   */
  async rows(): Promise<string[]> {
    const rows: string[] = []
    for (const item of await this.elementBy(role('listitem')).all()) {
      const depth = Number(await item.attribute('data-depth'))
      rows.push(`${'.'.repeat(depth)}${squash(await item.text())}`)
    }
    return rows
  }
}
host(role('region', { name: 'Trace waterfall' }))(TraceWaterfallHarness)

/** `<AiUsage>`: a region named "AI models", with a table of models. */
export class AiUsageHarness extends GridHostHarness {
  async rows(): Promise<string[]> {
    return this.grid('AI models').rowTexts()
  }
}
host(role('region', { name: 'AI models' }))(AiUsageHarness)

/** `<ReplayPlayer>`: a region named "Replay player". */
export class ReplayPlayerHarness extends ComponentHarness {
  /** `<events> events · <duration>`. */
  async meta(): Promise<string> {
    return (await this.elementBy(testId('replay-meta')).text()).trim()
  }

  /** The play or pause button is ready when the replay is loaded. */
  async ready(): Promise<boolean> {
    return this.elementBy(role('button', { name: /Play|Pause/ })).isEnabled()
  }

  async toggle(): Promise<void> {
    await this.elementBy(role('button', { name: /Play|Pause/ })).click()
  }

  async button(): Promise<string> {
    return (await this.elementBy(role('button', { name: /Play|Pause/ })).text()).trim()
  }

  /** The replayed page, in the iframe of rrweb. */
  page(): ReplayPageHarness {
    return this.childHarness(ReplayPageHarness)
  }
}
host(role('region', { name: 'Replay player' }))(ReplayPlayerHarness)

/**
 * The page in the iframe of the replay player. rrweb hides the iframe from the accessibility
 * tree, so the methods use test ids and text, not roles.
 */
export class ReplayPageHarness extends ComponentHarness {
  /** The text of the element with `data-test-<id>`. */
  async textOf(id: string): Promise<string> {
    return (await this.elementBy(testId(id)).text()).trim()
  }

  async hasText(value: string): Promise<boolean> {
    return (await this.elementBy(text(value)).count()) > 0
  }
}
host(frame(testId('replay-frame')))(ReplayPageHarness)

/** One condition as the rows give it. */
export interface ConditionRowValues {
  kind?: string
  threshold?: string
  span?: string
  vital?: string
}

/** `<AlertConditionsControl>`: a group named "Conditions", with one list item for each. */
export class AlertConditionsHarness extends ComponentHarness {
  /** Each condition as `<kind> <vital or span> <threshold>`, with `-` for a field it has not. */
  async conditions(): Promise<string[]> {
    const count = await this.elementBy(role('listitem')).count()
    const rows: string[] = []
    for (let n = 1; n <= count; n++) {
      const field = async (name: string) => {
        const input = this.elementBy(label(`${name} of condition ${n}`))
        return (await input.count()) ? (await input.inputValue()) || '-' : '-'
      }
      const kind = await field('Kind')
      const detail = kind === 'vital' ? await field('Vital') : await field('Span')
      rows.push(`${kind} ${detail} ${await field('Threshold')}`)
    }
    return rows
  }

  async add(): Promise<void> {
    await this.elementBy(role('button', { name: 'Add a condition' })).click()
  }

  async set(n: number, values: ConditionRowValues): Promise<void> {
    if (values.kind !== undefined)
      await this.elementBy(label(`Kind of condition ${n}`)).selectOption(values.kind)
    if (values.vital !== undefined)
      await this.elementBy(label(`Vital of condition ${n}`)).selectOption(values.vital)
    if (values.span !== undefined)
      await this.elementBy(label(`Span of condition ${n}`)).fill(values.span)
    if (values.threshold !== undefined)
      await this.elementBy(label(`Threshold of condition ${n}`)).fill(values.threshold)
  }

  async remove(n: number): Promise<void> {
    await this.elementBy(role('button', { name: `Remove condition ${n}` })).click()
  }
}
host(role('group', { name: 'Conditions' }))(AlertConditionsHarness)
