// The harness of the test-app navigation. It reads the same in QUnit, Playwright and Jig.
import { ComponentHarness, Harness, role, testId } from '@harnessed-ts/core'
import type { Query } from '@harnessed-ts/core'

/** The links that `canVisit` shows. */
export class AppNav extends ComponentHarness {
  get links(): Query {
    return this.elementBy(testId(/^link-/))
  }
  link(name: string): Query {
    return this.elementBy(testId(`link-${name}`))
  }
}
Harness({ host: testId('app-nav') })(AppNav, {
  kind: 'class',
  name: 'AppNav',
  addInitializer: () => {},
  metadata: {},
})

/** The heading of the invoice route. */
export class InvoiceView extends ComponentHarness {
  title(): Promise<string> {
    return this.self.text()
  }
}
Harness({ host: role('heading', { level: 2 }) })(InvoiceView, undefined as never)
