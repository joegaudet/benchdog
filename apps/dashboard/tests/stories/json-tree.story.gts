import type { PlayContext } from '@jig-ts/harnessed'
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

import JsonTree from 'benchdog-dashboard/components/json-tree'

/** `<JsonTree>`: the text of the tree, with each key and value. */
class JsonTreeHarness extends ComponentHarness {
  async text(): Promise<string> {
    return (await this.elementBy(testId('json')).first().text()).replace(/\s+/g, ' ').trim()
  }
}
Harness({ host: testId('json-tree-story') as Selector })(
  JsonTreeHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

// FR-7: an object of a console argument, open to depth 4. A value is text, never HTML.
const value = {
  step: 'address',
  items: 3,
  html: '<b>not bold</b>',
  a: { b: { c: { d: { e: 'deep' } } } },
}

export const story = {
  name: 'Observe/JSON tree',
  parameters: { order: 11 },
  harness: JsonTreeHarness,
  play: async ({ env }: PlayContext<JsonTreeHarness>) => {
    const tree = new JsonTreeHarness(env)
    await tree.text().should.match(/step: "address" items: 3 html: "<b>not bold<\/b>"/)
    await tree.text().should.match(/d: \{1 keys\}/)
  },
}

export const template = <template>
  <div data-test-json-tree-story><JsonTree @value={{value}} /></div>
</template>
