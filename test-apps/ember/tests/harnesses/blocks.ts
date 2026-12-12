// `<Flag>`, `<Can>` and their helpers have no element of their own: they only show a block or
// not. A test wraps its blocks in `data-testid="blocks"` and gives each block a test id.
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'

/** The blocks of a test template that show now. */
export class ShownBlocks extends ComponentHarness {
  /** The test id of each block that shows, in document order. */
  async names(): Promise<(string | null)[]> {
    return this.elementBy(testId(/./)).map(block => block.attribute('data-testid'))
  }

  /** The text of the block with this test id. */
  text(name: string): Promise<string> {
    return this.elementBy(testId(name)).text()
  }
}
// The app compiles legacy decorators, so a call sets the host and not `@Harness`.
Harness({ host: testId('blocks') })(ShownBlocks, undefined as never)
