// The harnesses of the trace view (Phase 31d, the code links PRD).
import { ComponentHarness, Harness, label, role, testId } from '@harnessed-ts/core'
import { click, doubleClick, focus, settled, triggerKeyEvent } from '@ember/test-helpers'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { GridHarness } from '@ember-lattice/test-support'

type HarnessClass = abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown
const host = (selector: Selector) => (Class: HarnessClass) =>
  Harness({ host: selector })(Class, undefined as never)

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

/** `<SpanPanel>`: the selected span, with the tabs Overview, Attributes, Errors and Logs (FR-5). */
export class SpanPanelHarness extends ComponentHarness {
  async name(): Promise<string> {
    return squash(await this.elementBy(role('heading', { level: 2 })).text())
  }

  /** The line under the name: the service, the kind, the duration, the start and the status. */
  async summary(): Promise<string> {
    return squash(await this.elementBy(testId('span-summary')).text())
  }

  /** The tab names with their counts: `Errors 1`. */
  async tabs(): Promise<string[]> {
    return (await this.elementBy(role('tab')).texts()).map(squash)
  }

  async open(tab: string): Promise<void> {
    await this.elementBy(role('tab', { name: new RegExp(`^${tab}`) })).click()
  }

  /** The headings of the sections of the open tab. */
  async sections(): Promise<string[]> {
    return (await this.elementBy(role('heading', { level: 3 })).texts()).map(squash)
  }

  /** The code origin: `<function> <file>:<line>`, or `''`. */
  async origin(): Promise<string> {
    const origin = this.elementBy(testId('span-origin'))
    return (await origin.count()) ? squash(await origin.text()) : ''
  }

  /** The exception: `<type>: <message>`, or `''`. */
  async exception(): Promise<string> {
    const exception = this.elementBy(testId('span-exception'))
    return (await exception.count()) ? squash(await exception.text()) : ''
  }

  /** The logs of the span: `<level> <text>`. */
  async logs(): Promise<string[]> {
    return (await this.elementBy(testId('span-log')).texts()).map(squash)
  }

  /** The attribute groups in order: `<group>: <key>=<value>, …`. */
  async attributeGroups(): Promise<string[]> {
    const groups = new Map<string, string[]>()
    for (const row of await this.elementBy(testId('attribute')).all()) {
      const group = (await row.attribute('data-test-attribute')) ?? ''
      const key = (await row.attribute('data-key')) ?? ''
      const value = squash(await row.text())
        .slice(key.length)
        .trim()
      groups.set(group, [...(groups.get(group) ?? []), `${key}=${value}`])
    }
    return [...groups].map(([group, pairs]) => `${group}: ${pairs.join(', ')}`)
  }
}
host(role('complementary', { name: 'Span' }))(SpanPanelHarness)

/** `<FlameGraph>`: one button for each span bar, in rows by depth (FR-2, DEC-8). */
export class FlameGraphHarness extends ComponentHarness {
  #bar(name: string, service?: string): HTMLElement {
    const bars = [...document.querySelectorAll<HTMLElement>('[data-test-flame-bar]')]
    const bar = bars.find(
      b => b.dataset.testFlameBar === name && (!service || b.dataset.service === service),
    )
    if (!bar) throw new Error(`No bar "${name}" in the flame graph`)
    return bar
  }

  async rowCount(): Promise<number> {
    return Number(await this.elementBy(testId('flame-rows')).attribute('data-rows'))
  }

  /** The bars in tree order: `<row> <name> <start ms>-<end ms>`. Merged bars are `<row> N small spans`. */
  async bars(): Promise<string[]> {
    await settled()
    return [...document.querySelectorAll<HTMLElement>('[data-test-flame-bar]')].map(b =>
      b.dataset.merged
        ? `${Number(b.dataset.depth) + 1} ${b.dataset.testFlameBar}`
        : `${Number(b.dataset.depth) + 1} ${b.dataset.testFlameBar} ${b.dataset.start}-${b.dataset.end}`,
    )
  }

  /** The names of the bars that are not dimmed, in tree order. */
  async undimmed(): Promise<string[]> {
    await settled()
    return [...document.querySelectorAll<HTMLElement>('[data-test-flame-bar]:not([data-dim])')].map(
      b => b.dataset.testFlameBar ?? '',
    )
  }

  /** The time range of the axis: `0 ms – 1.05 s`. */
  async axis(): Promise<string> {
    return squash(await this.elementBy(testId('flame-range')).text())
  }

  async click(name: string): Promise<void> {
    await click(this.#bar(name))
  }

  async zoomTo(name: string): Promise<void> {
    await doubleClick(this.#bar(name))
  }

  async focus(name: string, service?: string): Promise<void> {
    await focus(this.#bar(name, service))
  }

  /** Presses a key on the bar with the focus, or on the graph. */
  async press(key: string): Promise<void> {
    const target = document.activeElement?.closest('[data-test-flame-rows]')
      ? document.activeElement
      : this.#graph()
    await triggerKeyEvent(target as Element, 'keydown', key)
  }

  /** The accessible name of the bar with the focus (its text, with the hidden parts), or `''`. */
  async focused(): Promise<string> {
    await settled()
    return squash(document.activeElement?.textContent ?? '')
  }

  #graph(): HTMLElement {
    const graph = document.querySelector<HTMLElement>('[data-test-flame-rows]')
    if (!graph) throw new Error('No flame graph')
    return graph
  }
}
host(role('group', { name: 'Flame graph' }))(FlameGraphHarness)

/** The waterfall of the trace page (FR-3): the rows of the spans in tree order. */
export class WaterfallViewHarness extends ComponentHarness {
  /** The names of the rows in view, in order. */
  async names(): Promise<string[]> {
    await settled()
    return [...document.querySelectorAll('.bd-waterfall-row')].map(r =>
      squash(r.querySelector('.bd-waterfall-pick, .bd-waterfall-name .bd-mono')?.textContent ?? ''),
    )
  }

  /** The names of the rows on the critical path. */
  async critical(): Promise<string[]> {
    await settled()
    return [...document.querySelectorAll('.bd-waterfall-row')]
      .filter(r => r.querySelector('[data-crit]'))
      .map(r => squash(r.querySelector('.bd-waterfall-pick')?.textContent ?? ''))
  }

  async axis(): Promise<string> {
    return squash(await this.elementBy(testId('waterfall-axis')).text())
  }

  /** Collapses or expands the first span with the name. */
  async toggle(name: string): Promise<void> {
    const button = document.querySelector<HTMLElement>(`[data-test-toggle-span="${name}"]`)
    if (!button) throw new Error(`No toggle for "${name}"`)
    await click(button)
  }

  /** `3 hidden` for each collapsed row. */
  async hiddenCounts(): Promise<string[]> {
    return (await this.elementBy(testId('hidden-count')).texts()).map(t =>
      squash(t).replace(/^· /, ''),
    )
  }

  async collapseAll(): Promise<void> {
    await this.elementBy(role('button', { name: 'Collapse all' })).click()
  }

  async expandAll(): Promise<void> {
    await this.elementBy(role('button', { name: 'Expand all' })).click()
  }
}
host(role('region', { name: 'Trace waterfall' }))(WaterfallViewHarness)

/** The span list of the trace page (FR-4): a Lattice grid. */
export class SpanListHarness extends GridHarness {
  /** The text of each row, the cells joined by a space. */
  async rowTexts(): Promise<string[]> {
    await settled()
    return [
      ...document.querySelectorAll('[role=grid][aria-label="Span list"] [role=row][data-row-id]'),
    ].map(r =>
      squash([...r.querySelectorAll('[role=gridcell]')].map(c => c.textContent ?? '').join(' ')),
    )
  }

  /** Clicks the row whose text starts with `text`. */
  async clickRow(text: string): Promise<void> {
    await settled()
    const row = [
      ...document.querySelectorAll<HTMLElement>(
        '[role=grid][aria-label="Span list"] [role=row][data-row-id]',
      ),
    ].find(r =>
      squash(
        [...r.querySelectorAll('[role=gridcell]')].map(c => c.textContent ?? '').join(' '),
      ).startsWith(text),
    )
    if (!row) throw new Error(`No span list row "${text}"`)
    await click(row.querySelector<HTMLElement>('[role=gridcell]')!)
  }
}
host(role('grid', { name: 'Span list' }))(SpanListHarness)

/** The trace page: the header, the legend, the view and the span panel (FR-1 to FR-5). */
export class TraceViewHarness extends ComponentHarness {
  async title(): Promise<string> {
    return squash(await this.elementBy(role('heading', { level: 1 })).text())
  }

  async titleService(): Promise<string> {
    return squash(await this.elementBy(testId('trace-service')).text())
  }

  async status(): Promise<string> {
    return squash(await this.elementBy(testId('trace-status')).text())
  }

  /** The facts of the header: `1.05 s total`, `15 spans`, `Release 1.2 (3f9a2c1)`, … */
  async facts(): Promise<string[]> {
    return (await this.elementBy(testId('trace-fact')).texts()).map(squash)
  }

  /** The link of the commit of the release, or `''`. */
  async commitLink(): Promise<string> {
    const link = this.elementBy(testId('trace-commit'))
    return (await link.count()) ? ((await link.attribute('href')) ?? '') : ''
  }

  /** The service legend: `<service> <percent>%`, the most exec time first. */
  async legend(): Promise<string[]> {
    return (await this.elementBy(testId('legend-key')).texts()).map(squash)
  }

  /** Selects the first span with the name in the view: a flame bar or a waterfall row. */
  async pick(name: string): Promise<void> {
    await settled()
    const span = [
      ...document.querySelectorAll<HTMLElement>('[data-test-flame-bar], [data-test-pick-span]'),
    ].find(e => (e.dataset.testFlameBar ?? e.dataset.testPickSpan) === name)
    if (!span) throw new Error(`No span "${name}" in the view`)
    await click(span)
  }

  panel(): SpanPanelHarness {
    return this.childHarness(SpanPanelHarness)
  }

  waterfall(): WaterfallViewHarness {
    return this.childHarness(WaterfallViewHarness)
  }

  spanList(): SpanListHarness {
    return this.childHarness(SpanListHarness)
  }

  flame(): FlameGraphHarness {
    return this.childHarness(FlameGraphHarness)
  }

  /** The pressed button of the view switch. */
  async viewName(): Promise<string> {
    await settled()
    const pressed = document.querySelector('[data-test-trace-views] [aria-pressed="true"]')
    return squash(pressed?.textContent ?? '')
  }

  async showView(name: string): Promise<void> {
    await this.elementBy(role('button', { name })).click()
  }

  /** Types in "Find a span". */
  async find(text: string): Promise<void> {
    await this.elementBy(label('Find a span')).fill(text)
  }

  /** `3 of 15 spans`, or `''` with no search. */
  async matchCount(): Promise<string> {
    const count = this.elementBy(testId('match-count'))
    return (await count.count()) ? squash(await count.text()) : ''
  }

  async errorsOnly(on = true): Promise<void> {
    const box = this.elementBy(label('Errors only'))
    if (on) await box.check()
    else await box.uncheck()
  }

  async criticalPath(on = true): Promise<void> {
    const box = this.elementBy(label('Critical path'))
    if (on) await box.check()
    else await box.uncheck()
  }
}
host(role('region', { name: 'Trace' }))(TraceViewHarness)
