// Harnesses for the guide. The guide names its test elements `data-test-<name>`, and the test
// helper sets `testIdAttribute` to `data-test-*`.
import { ComponentHarness, Harness, role, testId } from '@harnessed-ts/core'
import type { Query, Selector } from '@harnessed-ts/core'

/** Pages load their Markdown when they open. */
const LOAD = { timeout: 15000 }

/** Applies `@Harness({ host })` with no decorator syntax. It changes the class in place. */
function host(
  Class: abstract new (...args: never[]) => ComponentHarness,
  selector: Selector,
): void {
  Harness({ host: selector })(Class, undefined as never)
}

/** A heading and the link to itself that the guide gives it. */
export class SectionHeading extends ComponentHarness {
  /** The `id` of the heading, and the `href` and label of its link, or `null` with no link. */
  async anchor(): Promise<{
    id: string | null
    link: { href: string | null; label: string | null } | null
  }> {
    const link = this.elementBy(role('link'))
    return {
      id: await this.self.attribute('id'),
      link: (await link.count())
        ? { href: await link.attribute('href'), label: await link.attribute('aria-label') }
        : null,
    }
  }
}
host(SectionHeading, role('heading'))

/** A section heading of a page: an `<h2>`. */
class PageSection extends SectionHeading {}
host(PageSection, role('heading', { level: 2 }))

/** The headings of prose, in document order, with the links that `linkHeadings` adds. */
export class LinkedProse extends ComponentHarness {
  headings(): Promise<Awaited<ReturnType<SectionHeading['anchor']>>[]> {
    return this.childHarness(SectionHeading).map(heading => heading.anchor())
  }
}
host(LinkedProse, role('article'))

/** The `<main>` of a guide page: the page, or the error that it could not load. */
export class GuidePage extends ComponentHarness {
  private get heading(): Query {
    return this.elementBy(role('heading', { level: 1 })).first()
  }
  private get alert(): Query {
    return this.elementBy(role('alert'))
  }

  /** Waits until the page or its error shows. */
  async ready(): Promise<void> {
    await Promise.any([this.heading.waitFor('visible', LOAD), this.alert.waitFor('visible', LOAD)])
  }

  /** The text of the load error, or `null` when the page loaded. */
  async error(): Promise<string | null> {
    return (await this.alert.count()) ? this.alert.text() : null
  }

  /** The text of the first `<h1>`. */
  title(): Promise<string> {
    return this.heading.text()
  }

  /** The `id` of each `<h2>` that has an id but no link to itself. */
  async unlinkedSections(): Promise<string[]> {
    const sections = await this.childHarness(PageSection).map(heading => heading.anchor())
    return sections
      .filter(({ id }) => id !== null)
      .filter(({ id, link }) => link?.href !== `#${id}`)
      .map(({ id }) => id as string)
  }
}
host(GuidePage, role('main'))

/** An item of the contents. A section holds a list of its pages. */
class SidebarItem extends ComponentHarness {
  /** The label of a section, without its pages, or `null` for a page. */
  async section(): Promise<string | null> {
    const pages = this.elementBy(role('list'))
    if ((await pages.count()) === 0) return null
    const all = await this.self.text()
    return all.slice(0, all.length - (await pages.first().text()).length).trim()
  }
}
host(SidebarItem, role('listitem'))

/** The contents of the guide. */
export class GuideSidebar extends ComponentHarness {
  /** The labels of the sections, in order. */
  async sections(): Promise<string[]> {
    const labels = await this.childHarness(SidebarItem).map(item => item.section())
    return labels.filter(label => label !== null)
  }

  /** The text of each link to the page that shows now. Kolay marks it with `class="active"`. */
  async activePages(): Promise<string[]> {
    const links = await this.elementBy(role('link')).filter(async link =>
      ((await link.attribute('class')) ?? '').split(/\s+/).includes('active'),
    )
    return Promise.all(links.map(link => link.text()))
  }
}
host(GuideSidebar, role('navigation', { name: 'Guide' }))

/** The live evaluator on the evaluation page. */
export class LiveEvaluator extends ComponentHarness {
  async ready(): Promise<void> {
    await this.elementBy(testId('result')).waitFor('visible', LOAD)
  }
  async setActor(id: string): Promise<void> {
    await this.elementBy(testId('actor')).fill(id)
  }
  /** The result of `evaluate(…)`, as the evaluator shows it. */
  result(): Promise<string> {
    return this.elementBy(testId('result')).text()
  }
}
host(LiveEvaluator, testId('live-evaluator'))
