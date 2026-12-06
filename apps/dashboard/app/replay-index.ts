import {
  BENCHDOG_EVENT_TAG,
  CONSOLE_PLUGIN,
  INACTIVITY_MS,
  failedStatus,
  isUserInput,
} from '@benchdog-ts/core'
import type { BenchdogEvent, ReplayEvent } from '@benchdog-ts/core'

/** The kind of a row of the inspector. */
export type RowKind =
  | 'navigation'
  | 'click'
  | 'input'
  | 'state'
  | 'flag'
  | 'request'
  | 'error'
  | 'signal'
  | 'visibility'
  | 'console'

/** One row of the inspector: a time in the replay and what happened then. */
export interface ReplayRow {
  /** Unique in the replay. A request with a span uses its span id (the `row` query param). */
  id: string
  kind: RowKind
  /** Replay time in ms. */
  time: number
  /** The text of the row, as plain text. */
  text: string
  level?: 'error' | 'warn'
  traceId?: string
  spanId?: string
  /** The Harnessed selector of a click, an input or a signal. */
  selector?: string
  /** The Benchdog event or the console record of the row. */
  payload?: BenchdogEvent | ConsoleRecord
}

/** A console record of the rrweb console plugin. */
export interface ConsoleRecord {
  kind: 'console'
  level: string
  payload: string[]
  trace: string[]
}

/** The kind of a marker of the timeline. */
export type MarkerKind = 'navigation' | 'input' | 'failed' | 'error' | 'signal'

/** A marker of the timeline. */
export interface Marker {
  kind: MarkerKind
  time: number
  text: string
  rowId: string
}

/** A time span of the replay, in ms of replay time. */
export interface Period {
  from: number
  to: number
}

/** A gap in the data: the chunks between two times are missing. Absolute ms times. */
export interface DataGap {
  from: number
  to: number
}

/** The text of a console argument: a JSON string shows as its value, other JSON as JSON. */
export function consoleText(payload: readonly string[]): string {
  return payload
    .map(arg => {
      try {
        const value: unknown = JSON.parse(arg)
        return typeof value === 'string' ? value : arg
      } catch {
        return arg
      }
    })
    .join(' ')
}

/** The path of a URL of the page's origin, or the host and the path of another origin. */
export function requestName(url: string, origin: string): string {
  try {
    const u = new URL(url)
    return u.origin === origin ? `${u.pathname}${u.search}` : `${u.host}${u.pathname}`
  } catch {
    return url
  }
}

/** `mm:ss.s`. */
export function clockText(ms: number): string {
  const tenths = Math.max(0, Math.floor(ms / 100))
  const minutes = Math.floor(tenths / 600)
  const seconds = (tenths % 600) / 10
  return `${String(minutes).padStart(2, '0')}:${seconds.toFixed(1).padStart(4, '0')}`
}

/** A time in words for a screen reader: `35 seconds`, `1 minute 42 seconds`. */
export function timeWords(ms: number): string {
  const total = Math.floor(ms / 1000)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  const part = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
  if (!minutes) return part(seconds, 'second')
  return seconds ? `${part(minutes, 'minute')} ${part(seconds, 'second')}` : part(minutes, 'minute')
}

/** A serialized node of an rrweb snapshot, as far as the index reads it. */
interface SnapshotNode {
  id: number
  type: number
  tagName?: string
  attributes?: Record<string, string | number | boolean | null>
  childNodes?: SnapshotNode[]
}

interface NodeInfo {
  tag: string
  attrs: Record<string, string>
  parent: number | null
}

/**
 * The rows, the markers and the time spans of one replay, from its events. The player builds it
 * one time, when the replay loads; each panel reads it with the time of the clock.
 */
export class ReplayIndex {
  /** The time of the first event (ms since the epoch). */
  readonly start: number
  /** The replay time of the last event, in ms. */
  readonly duration: number
  /** The viewport of the first meta event, or `null`. */
  readonly viewport: { width: number; height: number } | null
  readonly hasSnapshot: boolean
  /** `true` when the SDK wrote Benchdog events (0.6 and later). */
  readonly hasBenchdogEvents: boolean
  /** The reason of the stop event, or `null`. */
  readonly stopReason: string | null
  readonly activity: ReplayRow[] = []
  readonly console: ReplayRow[] = []
  readonly network: ReplayRow[] = []
  readonly errors: ReplayRow[] = []
  readonly signals: ReplayRow[] = []
  /** Periods of more than 10 s with no user input: the player can skip them. */
  readonly inactive: Period[] = []
  /** Periods with the tab hidden. */
  readonly hidden: Period[] = []
  /** Periods with no data (missing chunks). */
  readonly gaps: Period[] = []
  /** The meta event of the SDK, or `null`. */
  readonly meta: Extract<BenchdogEvent, { kind: 'meta' }> | null = null
  /** The flags that the page checked, in order, one time each. */
  readonly flags: Extract<BenchdogEvent, { kind: 'flag' }>[] = []
  private readonly urls: { time: number; url: string }[] = []
  private readonly sizes: { time: number; width: number; height: number }[] = []
  private readonly origin: string

  constructor(events: readonly unknown[], gaps: readonly DataGap[] = []) {
    const list = (events as ReplayEvent[])
      .filter(e => e && typeof e.timestamp === 'number')
      .sort((a, b) => a.timestamp - b.timestamp)
    this.start = list[0]?.timestamp ?? 0
    this.duration = list.length ? list.at(-1)!.timestamp - this.start : 0
    const at = (t: number) => t - this.start
    const first4 = list.find(e => e.type === 4)?.data as
      { href?: string; width?: number; height?: number } | undefined
    this.viewport =
      first4?.width && first4.height ? { width: first4.width, height: first4.height } : null
    this.hasSnapshot = list.some(e => e.type === 2)
    let origin = ''
    try {
      origin = new URL(first4?.href ?? '').origin
    } catch {
      origin = ''
    }
    this.origin = origin
    const nodes = new Map<number, NodeInfo>()
    this.hasBenchdogEvents = list.some(
      e => e.type === 5 && (e.data as { tag?: string })?.tag === BENCHDOG_EVENT_TAG,
    )
    let stop: string | null = null
    let n = 0
    const id = (prefix: string) => `${prefix}-${++n}`
    const traceCounts = new Map<string, number>()
    let lastInput: number | null = null
    let hiddenAt: number | null = null
    let lastInputRow = null as ReplayRow | null

    for (const e of list) {
      const t = at(e.timestamp)
      if (e.type === 4) {
        const d = e.data as { href?: string; width?: number; height?: number }
        if (d.href) this.urls.push({ time: t, url: d.href })
        if (d.width && d.height) this.sizes.push({ time: t, width: d.width, height: d.height })
        if (!this.hasBenchdogEvents && d.href && t > 0) {
          this.activity.push({
            id: id('nav'),
            kind: 'navigation',
            time: t,
            text: `Navigate ${d.href}`,
          })
        }
      }
      if (e.type === 2) walkSnapshot((e.data as { node: SnapshotNode }).node, null, nodes)
      if (e.type === 3) {
        const d = e.data as {
          source?: number
          type?: number
          id?: number
          adds?: { parentId: number; node: SnapshotNode }[]
          width?: number
          height?: number
        }
        if (d.source === 0)
          for (const add of d.adds ?? []) walkSnapshot(add.node, add.parentId, nodes)
        if (d.source === 4 && d.width && d.height) {
          this.sizes.push({ time: t, width: d.width, height: d.height })
        }
        if (isUserInput(e)) {
          if (lastInput !== null && t - lastInput > INACTIVITY_MS) {
            this.inactive.push({ from: lastInput, to: t })
          }
          lastInput = t
        }
        // An rrweb click (MouseInteraction type 2) of an older SDK, and each input.
        if (d.source === 2 && d.type === 2 && !this.hasBenchdogEvents && d.id !== undefined) {
          const selector = selectorOf(nodes, d.id)
          this.activity.push({
            id: id('click'),
            kind: 'click',
            time: t,
            text: `Click ${selector}`,
            selector,
          })
        }
        if (d.source === 5 && d.id !== undefined) {
          const selector = selectorOf(nodes, d.id)
          // One row for each run of input in one element.
          if (lastInputRow?.selector !== selector || t - lastInputRow.time >= 2000) {
            lastInputRow = {
              id: id('input'),
              kind: 'input',
              time: t,
              text: `Input ${selector} · value masked`,
              selector,
            }
            this.activity.push(lastInputRow)
          }
        }
      }
      if (e.type === 6) {
        const d = e.data as {
          plugin?: string
          payload?: { level: string; payload: string[]; trace: string[] }
        }
        if (d.plugin === CONSOLE_PLUGIN && d.payload) {
          const level = d.payload.level
          this.console.push({
            id: id('console'),
            kind: 'console',
            time: t,
            text: consoleText(d.payload.payload),
            ...(level === 'error'
              ? { level: 'error' as const }
              : level === 'warn'
                ? { level: 'warn' as const }
                : {}),
            payload: { kind: 'console', ...d.payload },
          })
        }
      }
      if (e.type === 5 && (e.data as { tag?: string })?.tag === BENCHDOG_EVENT_TAG) {
        const p = (e.data as { payload: BenchdogEvent }).payload
        switch (p.kind) {
          case 'meta':
            ;(this as { meta: typeof p }).meta = p
            break
          case 'navigation': {
            this.urls.push({ time: t, url: p.url })
            this.activity.push({
              id: id('nav'),
              kind: 'navigation',
              time: t,
              text: `Navigate ${requestName(p.url, origin) || p.url}${p.route ? ` · route ${p.route}` : ''}`,
              payload: p,
            })
            break
          }
          case 'interaction': {
            const row: ReplayRow = {
              id: p.spanId,
              kind: 'click',
              time: t,
              text: `${p.action === 'submit' ? 'Submit' : 'Click'} ${p.selector}`,
              selector: p.selector,
              traceId: p.traceId,
              spanId: p.spanId,
              payload: p,
            }
            this.activity.push(row)
            break
          }
          case 'state':
            this.activity.push({
              id: id('state'),
              kind: 'state',
              time: t,
              text: `State ${p.machine}: ${p.to}`,
              payload: p,
            })
            break
          case 'flag':
            if (!this.flags.some(f => f.key === p.key)) this.flags.push(p)
            this.activity.push({
              id: id('flag'),
              kind: 'flag',
              time: t,
              text: `Flag ${p.key} = ${String(p.variation ?? p.value)}`,
              payload: p,
            })
            break
          case 'request': {
            const time = at(p.start)
            const row: ReplayRow = {
              id: p.spanId ?? id('request'),
              kind: 'request',
              time,
              text: `${p.method} ${requestName(p.url, origin)} ${p.status || 'failed'}`,
              ...(failedStatus(p.status) ? { level: 'warn' as const } : {}),
              ...(p.traceId ? { traceId: p.traceId, spanId: p.spanId } : {}),
              payload: p,
            }
            this.network.push(row)
            if (p.initiator === 'fetch' || p.initiator === 'xhr') this.activity.push(row)
            if (p.traceId) traceCounts.set(p.traceId, (traceCounts.get(p.traceId) ?? 0) + 1)
            break
          }
          case 'error': {
            const row: ReplayRow = {
              id: `error-${Math.round(t)}`,
              kind: 'error',
              time: t,
              text: `${p.type}: ${p.message}`,
              level: 'error',
              ...(p.traceId ? { traceId: p.traceId, spanId: p.spanId } : {}),
              payload: p,
            }
            this.errors.push(row)
            this.activity.push(row)
            break
          }
          case 'signal': {
            const time = p.time ? at(p.time) : t
            const name = { rage: 'Rage click', dead: 'Dead click', error: 'Error click' }[p.signal]
            const row: ReplayRow = {
              id: `signal-${p.signal}-${Math.round(time)}`,
              kind: 'signal',
              time,
              text: `${name} ${p.selector}${p.count > 1 ? ` × ${p.count}` : ''}`,
              level: p.signal === 'dead' ? 'warn' : 'error',
              selector: p.selector,
              payload: p,
            }
            this.signals.push(row)
            this.activity.push(row)
            break
          }
          case 'visibility':
            if (p.hidden) hiddenAt = t
            else if (hiddenAt !== null) {
              this.hidden.push({ from: hiddenAt, to: t })
              hiddenAt = null
            }
            this.activity.push({
              id: id('visibility'),
              kind: 'visibility',
              time: t,
              text: p.hidden ? 'Tab hidden' : 'Tab shown',
              payload: p,
            })
            break
          case 'stop':
            stop = p.reason
            break
          default:
            break
        }
      }
    }
    if (hiddenAt !== null) this.hidden.push({ from: hiddenAt, to: this.duration })
    // A click with the requests of its trace: "Click [data-test-place-order] → 2 requests".
    for (const row of this.activity) {
      const count = row.kind === 'click' && row.traceId ? (traceCounts.get(row.traceId) ?? 0) : 0
      if (count) row.text += ` → ${count} request${count === 1 ? '' : 's'}`
    }
    for (const gap of gaps) this.gaps.push({ from: at(gap.from), to: at(gap.to) })
    this.stopReason = stop
    const byTime = (a: ReplayRow, b: ReplayRow) => a.time - b.time
    for (const rows of [this.activity, this.console, this.network, this.errors, this.signals]) {
      rows.sort(byTime)
    }
  }

  /** The URL of the page at a replay time. */
  urlAt(time: number): string {
    let url = this.urls[0]?.url ?? ''
    for (const u of this.urls) if (u.time <= time) url = u.url
    return url
  }

  /** The viewport at a replay time. */
  viewportAt(time: number): { width: number; height: number } | null {
    let size = this.viewport
    for (const s of this.sizes) if (s.time <= time) size = { width: s.width, height: s.height }
    return size
  }

  /** The markers of the timeline, in time order. */
  get markers(): Marker[] {
    const marks: Marker[] = []
    for (const row of this.activity) {
      if (row.kind === 'navigation')
        marks.push({ kind: 'navigation', time: row.time, text: row.text, rowId: row.id })
      if (row.kind === 'click' || row.kind === 'input') {
        marks.push({ kind: 'input', time: row.time, text: row.text, rowId: row.id })
      }
    }
    for (const row of this.network) {
      if (row.level) marks.push({ kind: 'failed', time: row.time, text: row.text, rowId: row.id })
    }
    for (const row of this.errors)
      marks.push({ kind: 'error', time: row.time, text: row.text, rowId: row.id })
    for (const row of this.signals)
      marks.push({ kind: 'signal', time: row.time, text: row.text, rowId: row.id })
    return marks.sort((a, b) => a.time - b.time)
  }

  /**
   * The signals in time order: the errors, the failed requests and the frustration signals, with
   * the tab of their row. "Next signal" goes to them.
   */
  get signalRows(): { row: ReplayRow; tab: 'errors' | 'network' | 'activity' }[] {
    return [
      ...this.errors.map(row => ({ row, tab: 'errors' as const })),
      ...this.network.filter(r => r.level).map(row => ({ row, tab: 'network' as const })),
      ...this.signals.map(row => ({ row, tab: 'activity' as const })),
    ].sort((a, b) => a.row.time - b.row.time)
  }

  /** The row with this id in any list, or `undefined`. */
  row(id: string): ReplayRow | undefined {
    return [...this.activity, ...this.network, ...this.console, ...this.errors].find(
      r => r.id === id,
    )
  }

  /** The click count on an element with this selector. */
  clicksOn(selector: string): number {
    return this.activity.filter(r => r.kind === 'click' && r.selector === selector).length
  }

  /** The inactive period at a time, or `undefined`. */
  inactiveAt(time: number): Period | undefined {
    return this.inactive.find(p => time >= p.from && time < p.to)
  }
}

function walkSnapshot(node: SnapshotNode, parent: number | null, nodes: Map<number, NodeInfo>) {
  if (node.type === 2) {
    const attrs: Record<string, string> = {}
    for (const [k, v] of Object.entries(node.attributes ?? {})) {
      if (v !== null && v !== false) attrs[k] = String(v)
    }
    nodes.set(node.id, { tag: String(node.tagName ?? '').toLowerCase(), attrs, parent })
  } else {
    nodes.set(node.id, { tag: '', attrs: {}, parent })
  }
  for (const child of node.childNodes ?? []) walkSnapshot(child, node.id, nodes)
}

/** The Harnessed selector of a node, as the RUM names elements (`elementName`). */
function selectorOf(nodes: Map<number, NodeInfo>, id: number): string {
  for (let at: number | null = id; at !== null; at = nodes.get(at)?.parent ?? null) {
    const info = nodes.get(at)
    if (!info) break
    const test = Object.entries(info.attrs).find(([k]) => k.startsWith('data-test-'))
    if (test) return `[${test[0]}${test[1] ? `="${test[1]}"` : ''}]`
  }
  const info = nodes.get(id)
  if (!info?.tag) return 'unknown'
  const label = info.attrs['aria-label']
  return label
    ? `${info.tag} "${label}"`
    : info.attrs.id
      ? `${info.tag}#${info.attrs.id}`
      : info.tag
}
