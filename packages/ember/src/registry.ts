import type { FlagDeclarations } from '@benchdog-ts/client'

/**
 * Add your flag declarations here, for types in the service, the helpers and `<Flag>`:
 *
 * ```ts
 * declare module '@benchdog-ts/ember' {
 *   interface BenchdogRegistry {
 *     flags: typeof flags
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface BenchdogRegistry {}

/** The app's flag declarations, or any flags when the app has not declared them. */
export type AppFlags = BenchdogRegistry extends { flags: infer D extends FlagDeclarations }
  ? D
  : FlagDeclarations
