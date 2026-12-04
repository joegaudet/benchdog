import { replayMasked } from '@benchdog-ts/core'
import type { ReplayElement } from '@benchdog-ts/core'

import type { Rum } from './index.js'

/** The options of rrweb's `record` that the replay sets. */
export interface RecordOptions {
  emit(event: unknown): void
  maskAllInputs: boolean
  maskTextSelector: string
  maskTextFn(text: string, element: HTMLElement | null): string
  maskInputFn(text: string, element: HTMLElement): string
}

/** rrweb's `record`, or a fake for tests. It gives the function that stops the recording. */
export type RecordFn = (options: RecordOptions) => (() => void) | undefined

/** Options for {@link startReplay}. */
export interface ReplayOptions {
  /** The unmask list (OBSERVE.md section 5): `rules.unmask` of the client payload. */
  unmask?: string[]
  /** The share of page loads to record, from 0 to 1. Default 0.1. */
  sampleRate?: number
  /** Send a chunk this often. Default 5000. */
  chunkMs?: number
  /** rrweb's `record`. Default: `@rrweb/record`, which loads only now (it is not in the RUM budget). */
  record?: RecordFn
  /** A number from 0 to 1, for the sample. Default `Math.random`. */
  random?: () => number
  /** The id of the replay. Default: 16 random bytes as hex. */
  id?: string
}

/** A session replay that records. */
export interface Replay {
  readonly id: string
  /** Sends the events that are not sent yet. */
  flush(): void
  /** Stops the recording, and sends the last events. */
  stop(): void
}

/** The elements from the root to `element`, for `replayMasked`. */
export function elementPath(element: Element | null): ReplayElement[] {
  const path: ReplayElement[] = []
  for (let e = element; e; e = e.parentElement) {
    const attrs: Record<string, string> = {}
    for (const a of e.attributes) attrs[a.name] = a.value
    path.unshift({ tag: e.tagName.toLowerCase(), attrs })
  }
  return path
}

const hide = (text: string) => text.replace(/\S/g, '*')

/**
 * The rrweb options that mask all text and all input values, except in the elements that the
 * unmask list or `data-benchdog-unmask` shows (OBSERVE.md section 5.2). rrweb sends each text
 * node and each input value through the functions, so the rule of the spec decides.
 */
export function maskOptions(unmask: string[]): Omit<RecordOptions, 'emit'> {
  const masked = (element: Element | null) => replayMasked(unmask, elementPath(element))
  return {
    maskAllInputs: true,
    maskTextSelector: '*',
    maskTextFn: (text, element) => (masked(element) ? hide(text) : text),
    maskInputFn: (text, element) => (masked(element) ? hide(text) : text),
  }
}

const randomId = () =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), b =>
    b.toString(16).padStart(2, '0'),
  ).join('')

/**
 * Starts a session replay of the page with rrweb, when the user consents to replay and the page
 * load is in the sample. Else it gives `null` and loads nothing. The chunks go out through the
 * RUM core, and the spans and errors of the page carry the replay id.
 */
export async function startReplay(rum: Rum, options: ReplayOptions = {}): Promise<Replay | null> {
  if (rum.decision('replay') !== 'full') return null
  if ((options.random ?? Math.random)() >= (options.sampleRate ?? 0.1)) return null
  const record: RecordFn =
    options.record ?? ((await import('@rrweb/record')).record as unknown as RecordFn)
  const id = options.id ?? randomId()
  const events: unknown[] = []
  let seq = 0
  let stopRecord: (() => void) | undefined

  const stop = () => {
    clearInterval(timer)
    globalThis.removeEventListener?.('pagehide', onHide)
    stopRecord?.()
    stopRecord = undefined
    rum.setReplay(null)
  }
  const flush = () => {
    // A user can take back replay consent. Then the events that are not sent go away.
    if (rum.decision('replay') !== 'full') {
      events.length = 0
      stop()
      return
    }
    if (events.length) rum.replayChunk(id, seq++, events.splice(0))
  }
  const onHide = () => {
    flush()
    rum.flush()
  }

  rum.setReplay(id)
  stopRecord = record({
    emit: event => void events.push(event),
    ...maskOptions(options.unmask ?? []),
  })
  const timer = setInterval(flush, options.chunkMs ?? 5000)
  globalThis.addEventListener?.('pagehide', onHide)
  return {
    id,
    flush,
    stop() {
      flush()
      stop()
    },
  }
}
