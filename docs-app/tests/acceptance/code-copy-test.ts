import { module, test } from 'qunit'
import { setupApplicationTest } from 'docs-app/tests/helpers'
import { visit } from '@ember/test-helpers'
import { role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { ScribeHarness } from '@scribe-ts/test-support'
import source from '../../app/templates/getting-started/installation.md?raw'

module('Acceptance | code copy buttons', function (hooks) {
  setupApplicationTest(hooks)

  test('each code block of a guide page has a copy button (BRAND.md section 12)', async function (assert) {
    await visit('/getting-started/installation.md')
    const title = ScribeHarness.at(ember(), role('heading', { level: 1 }))
    await title.self.waitFor('visible', { timeout: 15000 })
    // Each fenced block of the Markdown source is one code block of the page.
    const blocks = source.split('\n').filter(line => line.startsWith('```')).length / 2
    assert.ok(blocks > 0)
    const buttons = ScribeHarness.at(ember(), role('button', { name: 'Copy' }))
    assert.strictEqual(await buttons.count(), blocks)
  })
})
