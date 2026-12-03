import type { Json } from '@benchdog-ts/client'
import type { BenchdogService } from '@benchdog-ts/ember'
import type { StorySetup } from '@jig-ts/ember'

/**
 * A story setup: Benchdog with these values and no network. When the story goes, the setup
 * clears the overrides that the toolbar set.
 */
export function withFlags(values: Record<string, Json>): StorySetup {
  return ({ owner }) => {
    const benchdog = (owner as { lookup(name: string): unknown }).lookup(
      'service:benchdog',
    ) as BenchdogService
    benchdog.configure({
      live: false,
      payload: {
        generatedAt: new Date(0).toISOString(),
        flags: Object.fromEntries(
          Object.entries(values).map(([key, value]) => [key, { value, variation: null }]),
        ),
      },
    })
    return () => benchdog.clearOverrides()
  }
}
