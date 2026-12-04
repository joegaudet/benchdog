import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import { auditA11y, setupBackend } from '../helpers.ts'
import { DashboardPageHarness } from '../harnesses/observe.ts'
import { ReplaySplitHarness } from '../harnesses/split.ts'
import { ingestHeroSession } from '../replay-fixture.ts'

const page = () => new DashboardPageHarness(ember())
const player = () => page().player()
const split = () => new ReplaySplitHarness()

// Phase 31c, WI-13: the player and the inspector are one split view (FR-17).
module('Acceptance | replay split view', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)
  hooks.beforeEach(() => {
    // The sizes stay in the browser: each test starts with the default sizes.
    for (const key of Object.keys(localStorage))
      if (key.startsWith('benchdog.replay.split')) localStorage.removeItem(key)
  })

  test('the player and the inspector are side by side, with the same height', async function (assert) {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout')
    await player().ready().should.be.true()
    await split().orientation().should.equal('horizontal')
    await split().panelIds().should.eql(['player', 'inspector'])
    await split().handleLabels().should.eql(['Resize the inspector'])
    const height = (await split().panelHeights())[0] ?? 0
    await split().panelHeights().should.eql([height, height])
    await split().fillsMain().should.be.true()
    await auditA11y(assert)
  })

  test('the handle moves from the keyboard, and the stage fits the new width', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout')
    await player().ready().should.be.true()
    const [before] = await split().sizes()
    await split().pressOnHandle(0, 'ArrowLeft')
    await split().size(0).should.be.below(before!)
    // Home makes the player its smallest (30%): the stage is then as narrow as it gets.
    const scale = await player().scalePercent()
    await split().pressOnHandle(0, 'Home')
    await split().size(0).should.equal(30)
    await player().scalePercent().should.be.below(scale)
  })

  test('the sizes stay after a reload', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout')
    await split().pressOnHandle(0, 'ArrowLeft')
    await split().pressOnHandle(0, 'ArrowLeft')
    const sizes = await split().sizes()
    await visit('/replays')
    await visit('/replays/replay-checkout')
    await split().sizes().should.eql(sizes)
  })

  test('only the inspector grid scrolls: the page stays in place', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout?tab=activity')
    await split().fillsMain().should.be.true()
    await page().inspector().gridFillsPanel('Activity').should.be.true()
  })
})
