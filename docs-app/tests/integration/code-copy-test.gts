import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { render } from '@ember/test-helpers'
import { role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { ScribeHarness } from '@scribe-ts/test-support'
import { codeCopy } from 'docs-app/code-copy'

module('Integration | codeCopy', function (hooks) {
  setupRenderingTest(hooks)

  test('gives each code block of the prose one copy button, and none to an example', async function (assert) {
    await render(
      <template>
        <article {{codeCopy}}>
          <pre class="shiki"><code>pnpm add @benchdog-ts/core</code></pre>
          <div class="example"><pre><code>example code</code></pre></div>
          <pre>{"enabled": true}</pre>
        </article>
      </template>,
    )
    const buttons = ScribeHarness.at(ember(), role('button'))
    assert.strictEqual(await buttons.count(), 1, 'one button: not the example, not a bare <pre>')
    await ScribeHarness.at(ember(), role('button', { name: 'Copy' })).should.be.present()
  })

  test('a click copies the code, not the text of the button', async function (assert) {
    const copied: string[] = []
    // An own property hides the getter of the prototype; the delete below shows it again.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    })
    try {
      await render(
        <template>
          <article {{codeCopy}}><pre><code>pnpm add @benchdog-ts/core</code></pre></article>
        </template>,
      )
      await ScribeHarness.at(ember(), role('button', { name: 'Copy' })).self.click()
      assert.deepEqual(copied, ['pnpm add @benchdog-ts/core'])
      await ScribeHarness.at(ember(), role('button', { name: 'Copied' })).should.be.present()
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard
    }
  })
})
