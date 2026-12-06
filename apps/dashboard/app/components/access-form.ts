/** Reads the value of an input event, for the Access pages. */
export const valueOf = (event: Event): string => (event.target as HTMLInputElement).value

/** The message of an error from the API. */
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))
