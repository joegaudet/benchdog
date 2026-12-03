import type Owner from '@ember/owner'
import type RouterService from '@ember/routing/router-service'
import type Transition from '@ember/routing/transition'

import type BenchdogService from './services/benchdog.ts'

/** The part of `@benchdog-ts/rum` that the Ember instrumentation uses. */
export interface RumLike {
  /** Starts a route span. Returns the function that ends it. */
  route(to: string, from?: string): () => void
  /** Adds a flag check to the active span. */
  flagChecked(key: string, variation: string | null): void
}

/**
 * Connects an Ember app to the RUM core: a route span for each transition (a child of the
 * interaction that started it), and each flag check of the `benchdog` service as an attribute of
 * the active span. Returns a function that removes the instrumentation.
 *
 * ```ts
 * // app/instance-initializers/rum.ts
 * export function initialize(owner) {
 *   instrumentRum(owner, createRum({ ... }))
 * }
 * ```
 */
export function instrumentRum(owner: Owner, rum: RumLike): () => void {
  const router = owner.lookup('service:router') as RouterService
  const benchdog = owner.lookup('service:benchdog') as BenchdogService
  let end: (() => void) | undefined

  const willChange = (transition: Transition) => {
    const to = transition.to?.name
    if (!to) return
    end?.()
    end = rum.route(to, transition.from?.name)
  }
  const didChange = () => {
    end?.()
    end = undefined
  }
  router.on('routeWillChange', willChange)
  router.on('routeDidChange', didChange)
  const stopFlags = benchdog.onEvaluation((key, variation) => rum.flagChecked(key, variation))

  return () => {
    router.off('routeWillChange', willChange)
    router.off('routeDidChange', didChange)
    stopFlags()
    end?.()
  }
}
