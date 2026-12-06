import { module, test } from 'qunit'
import { setupApplicationTest } from 'docs-app/tests/helpers'
import { fillIn, find, visit, waitFor } from '@ember/test-helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'

/**
 * Every guide page, as `<section>/<page>.md`, straight from docs-app/app/templates: a new page
 * is tested as soon as it exists, with no list to edit.
 */
const PAGES = Object.keys(
  import.meta.glob('../../app/templates/**/*.md', { query: '?raw', import: 'default' }),
)
  .map(path => path.replace('../../app/templates/', ''))
  .sort()

module('Acceptance | guide pages', function (hooks) {
  setupApplicationTest(hooks)

  for (const page of PAGES) {
    test(`${page} renders`, async function (assert) {
      await visit(`/${page}`)
      await waitFor('.guide-prose h1, .guide-error', { timeout: 15000 })
      const error = find('.guide-error')?.textContent?.trim()
      assert.notOk(error, `page error: ${error}`)
      assert.dom('.guide-prose h1').exists()
      // Every section heading links to itself, so it can be shared.
      for (const heading of document.querySelectorAll('.guide-prose h2[id]')) {
        assert.dom(heading.querySelector('a.heading-anchor')).hasAttribute('href', `#${heading.id}`)
      }
      await a11yAudit()
    })
  }

  test('the sidebar lists the sections in order', async function (assert) {
    await visit('/getting-started/introduction.md')
    await waitFor('.guide-prose h1', { timeout: 15000 })
    // A section's own label: its text, without the list of its pages.
    const sections = [...document.querySelectorAll('.guide-sidebar nav > ul > li')].map(li =>
      [...li.childNodes]
        .filter(node => !(node instanceof HTMLUListElement))
        .map(node => node.textContent)
        .join('')
        .trim(),
    )
    assert.deepEqual(sections, [
      'Getting Started',
      'Concepts',
      'Servers',
      'Front Ends',
      'Authz',
      'Operations',
      'Observe',
      'More',
    ])
    assert.dom('.guide-sidebar a.active').hasText('Introduction')
  })

  test('the guide starts at the introduction', async function (assert) {
    await visit('/')
    await waitFor('.guide-prose h1', { timeout: 15000 })
    assert.dom('.guide-prose h1').hasText('Introduction')
  })

  test('the live evaluator runs the real core', async function (assert) {
    await visit('/concepts/evaluation.md')
    await waitFor('[data-test-result]', { timeout: 15000 })
    await fillIn('[data-test-actor]', 'user:1')
    assert.dom('[data-test-result]').includesText('"gate": "actor"')
    await fillIn('[data-test-actor]', '')
    assert.dom('[data-test-result]').includesText('"gate": "fallthrough"')
  })
})
