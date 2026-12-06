import { module, test } from 'qunit'
import { setupApplicationTest } from 'ember-qunit'
import { visit } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'

import { auditA11y, setupBackend } from '../helpers.ts'
import { DashboardPageHarness } from '../harnesses/observe.ts'
import { ingestHeroSession } from '../replay-fixture.ts'

const page = () => new DashboardPageHarness(ember())
const player = () => page().player()

// Phase 31c, WI-16: the mouse of the user in the replay (FR-4).
module('Acceptance | replay mouse', function (hooks) {
  setupApplicationTest(hooks)
  const backend = setupBackend(hooks)

  test('the stage shows the cursor at the recorded position, with its click ripple', async function (assert) {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout?t=20')
    await player().ready().should.be.true()
    await player().cursor().should.equal('styled')
    await player().cursorAt().should.eql({ x: 200, y: 330 })
    await player().rippleAnimation().should.equal('click')
    await auditA11y(assert)
  })

  test('"Mouse trail" is off at first, draws the path when on, and stays after a reload', async function () {
    ingestHeroSession(backend().observe)
    await visit('/replays/replay-checkout')
    await player().ready().should.be.true()
    await player().mouseTrail().should.be.false()
    await player().trailShown().should.be.false()
    await player().toggleMouseTrail()
    await player().trailShown().should.be.true()
    await visit('/replays')
    await visit('/replays/replay-checkout')
    await player().ready().should.be.true()
    await player().mouseTrail().should.be.true()
    await player().trailShown().should.be.true()
    await player().toggleMouseTrail()
    await player().trailShown().should.be.false()
  })
})
