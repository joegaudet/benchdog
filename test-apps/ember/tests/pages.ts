import { Harness, role, testId } from '@harnessed-ts/core'
import { PageHarness } from '@harnessed-ts/page'

/** A page of the app: it is ready when its `<main>` shows. */
abstract class AppPage extends PageHarness {
  protected async waitForReady(): Promise<void> {
    await this.self.waitFor('visible')
  }

  /** The text of the `<h1>`. */
  async title(): Promise<string> {
    return this.elementBy(role('heading', { level: 1 })).text()
  }
}

/** `/checkout`: the new checkout. */
export class CheckoutPage extends AppPage {
  override get path() {
    return '/checkout'
  }
}

/** `/`: the home page. */
export class HomePage extends AppPage {
  override get path() {
    return '/'
  }
}

// The app compiles legacy decorators, so a call sets each host and not `@Harness`.
Harness({ host: testId('checkout') })(CheckoutPage, undefined as never)
Harness({ host: testId('home') })(HomePage, undefined as never)
