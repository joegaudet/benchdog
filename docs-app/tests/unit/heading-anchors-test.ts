import { module, test } from 'qunit'
import { linkHeadings } from 'docs-app/heading-anchors'
import { ember } from '@harnessed-ts/ember'

import { LinkedProse } from '../harnesses/guide.ts'

function prose(): HTMLElement {
  const element = document.createElement('article')
  element.innerHTML =
    '<h1>Title</h1><h2 id="setup">Setup</h2><p>…</p><h3 id="more">More</h3><h2>No id</h2>'
  return element
}

/** The harness of a prose element that is not in the document. */
function harness(element: HTMLElement): LinkedProse {
  const root = document.createElement('div')
  root.append(element)
  return new LinkedProse(ember({ root }))
}

const LINKED = [
  { id: null, link: null },
  { id: 'setup', link: { href: '#setup', label: 'Link to “Setup”' } },
  { id: 'more', link: { href: '#more', label: 'Link to “More”' } },
  { id: null, link: null },
]

module('Unit | linkHeadings', function () {
  test('gives every h2 and h3 with an id a link to itself', async function () {
    const element = prose()
    linkHeadings(element, '')
    await harness(element).headings().should.eql(LINKED)
  })

  test("leaves an example's own headings alone", async function () {
    const element = prose()
    element.insertAdjacentHTML(
      'beforeend',
      '<figure class="example"><div><h2 id="typography">Typography</h2></div></figure>',
    )
    linkHeadings(element, '')
    await harness(element)
      .headings()
      .should.eql([...LINKED, { id: 'typography', link: null }])
  })

  test('scrolls to the heading the hash names', function (assert) {
    const element = prose()
    const scrolled: string[] = []
    element.querySelector('#more')!.scrollIntoView = () => scrolled.push('more')
    assert.true(linkHeadings(element, '#more'), 'it found the target')
    assert.deepEqual(scrolled, ['more'])
  })

  test('ignores a hash that names nothing, and running twice adds one link', async function (assert) {
    const element = prose()
    assert.false(linkHeadings(element, '#nothing'), 'not there (yet)')
    linkHeadings(element, '')
    await harness(element).headings().should.eql(LINKED)
  })
})
