import { getOwner } from '@ember/owner'
import type RouterService from '@ember/routing/router-service'
import type { BooleanKey } from '@benchdog-ts/client'

import type { AppFlags } from './registry.ts'
import type BenchdogService from './services/benchdog.ts'

/**
 * Sends the user to another route when a flag is off. Call it in `beforeModel`:
 *
 * ```ts
 * async beforeModel() {
 *   await requireFlag(this, 'new-checkout', 'index')
 * }
 * ```
 *
 * It waits for the first payload, so a fresh page does not redirect before the values load.
 */
export async function requireFlag(
  context: object,
  key: BooleanKey<AppFlags>,
  redirectTo: string,
): Promise<boolean> {
  const owner = getOwner(context)
  if (!owner) throw new Error('requireFlag needs an object that has an owner, such as a route')
  const benchdog = owner.lookup('service:benchdog') as BenchdogService
  await benchdog.ready()
  if (benchdog.enabled(key)) return true
  const router = owner.lookup('service:router') as RouterService
  router.transitionTo(redirectTo)
  return false
}
