import { module, test } from 'qunit'
import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'

import { heroReplayEvents } from 'benchdog-dashboard/demo-replay'

interface RrwebEvent {
  type: number
  timestamp: number
  data: {
    source?: number
    type?: number
    x?: number
    y?: number
    positions?: { x: number; y: number; timeOffset: number }[]
  }
}

/** The mouse of a demo replay, as a harness: no method uses the DOM. */
class DemoMouseHarness extends ComponentHarness {
  static of(events: unknown[]): DemoMouseHarness {
    const harness = new DemoMouseHarness({ driver: 'none' })
    harness.events = events as RrwebEvent[]
    return harness
  }

  events: RrwebEvent[] = []

  /** Each mouse position: its time and its point. */
  private positions() {
    return this.events
      .filter(e => e.type === 3 && e.data.source === 1)
      .flatMap(e =>
        (e.data.positions ?? []).map(p => ({ t: e.timestamp + p.timeOffset, x: p.x, y: p.y })),
      )
      .sort((a, b) => a.t - b.t)
  }

  /**
   * Each click and input whose last second has a gap of more than 100 ms between two mouse
   * positions, or whose last position is not at the click, as `<kind> at <ms>`. `[]` when the
   * path to each one is smooth (FR-4).
   */
  async roughPaths(): Promise<string[]> {
    const positions = this.positions()
    const targets = this.events.filter(
      e => e.type === 3 && ((e.data.source === 2 && e.data.type === 2) || e.data.source === 5),
    )
    const rough: string[] = []
    for (const target of targets) {
      const t = target.timestamp
      const times = [
        t - 1000,
        ...positions.filter(p => p.t > t - 1000 && p.t <= t).map(p => p.t),
        t,
      ]
      const gap = Math.max(...times.slice(1).map((time, i) => time - times[i]!))
      const last = positions.filter(p => p.t <= t).at(-1)
      const atClick =
        target.data.source !== 2 || (last?.x === target.data.x && last?.y === target.data.y)
      if (gap > 100 || !atClick)
        rough.push(
          `${target.data.source === 5 ? 'input' : 'click'} at ${t - this.events[0]!.timestamp}`,
        )
    }
    return rough
  }
}

// No method uses the DOM: the host is only a name.
Harness({ host: testId('demo-mouse') as Selector })(
  DemoMouseHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

// Phase 31c, WI-16: the demo mouse moves about 20 times a second before each click and input.
module('Unit | demo mouse', function () {
  test('the hero replay has a smooth mouse path before each click and input', async function () {
    await DemoMouseHarness.of(heroReplayEvents()).roughPaths().should.eql([])
  })
})
