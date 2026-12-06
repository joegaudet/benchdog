// The harnesses of the trace view (Phase 31d, the code links PRD).
import { ComponentHarness, Harness, role, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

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

  /** Selects the first span with the name in the view. */
  async pick(name: string): Promise<void> {
    const spans = await this.elementBy(testId('pick-span')).all()
    for (const span of spans) {
      if ((await span.attribute('data-test-pick-span')) === name) return span.click()
    }
    throw new Error(`No span "${name}" in the view`)
  }

  panel(): SpanPanelHarness {
    return this.childHarness(SpanPanelHarness)
  }
}
host(role('region', { name: 'Trace' }))(TraceViewHarness)
