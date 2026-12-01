import type { Json } from './types.js'

/** The declaration of one flag in code: its type, and for a string flag its variations. */
export type FlagDeclaration =
  | { type: 'boolean' }
  | { type: 'string'; variations?: readonly string[] }
  | { type: 'number' }
  | { type: 'object' }

/** The flags that an app declares, by key. */
export type FlagDeclarations = Record<string, FlagDeclaration>

/** The value type of a declared flag. */
export type ValueOf<D extends FlagDeclaration> = D extends { type: 'boolean' }
  ? boolean
  : D extends { type: 'string'; variations: readonly (infer V extends string)[] }
    ? V
    : D extends { type: 'string' }
      ? string
      : D extends { type: 'number' }
        ? number
        : { [key: string]: Json }

/** The keys of the boolean flags. */
export type BooleanKey<D extends FlagDeclarations> = {
  [K in keyof D & string]: D[K] extends { type: 'boolean' } ? K : never
}[keyof D & string]

/**
 * Declares the flags that an app uses, so that a wrong key or value type is a compile error:
 *
 * ```ts
 * const flags = defineFlags({ 'new-checkout': { type: 'boolean' } })
 * ```
 */
export function defineFlags<const D extends FlagDeclarations>(declarations: D): D {
  return declarations
}
