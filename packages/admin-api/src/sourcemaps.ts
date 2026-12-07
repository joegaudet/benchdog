import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping'

/** The source map of one minified file. */
export interface StackMap {
  /** The path of the minified file, with no scheme and host (`assets/app-3f9a2c1d.js`). */
  file: string
  map: string
}

// `    at name (url:line:col)` or `    at url:line:col` (V8).
const V8 = /^(\s*at )(?:(.*?) \()?(.+):(\d+):(\d+)(\)?)$/
// `name@url:line:col` (Firefox and Safari).
const GECKO = /^(.*?)@(.+):(\d+):(\d+)$/

/** The path of a frame URL: no scheme, no host, no query and no fragment. */
const pathOf = (url: string) =>
  url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').replace(/[?#].*$/, '')

/** A position in the original source: the source path, the line and the column (from 1). */
export interface OriginalPosition {
  source: string
  line: number
  column: number
  name: string | null
}

/**
 * A function that gives the original position of a position (line and column from 1) in a
 * minified file, or `null`. The file uses the map of the file that its URL path ends with.
 */
export function positionMapper(
  maps: StackMap[],
): (url: string, line: number, column: number) => OriginalPosition | null {
  const traces = new Map<string, TraceMap>()
  const traceOf = (url: string): TraceMap | null => {
    const path = pathOf(url)
    const found = maps.find(m => path === m.file || path.endsWith(`/${m.file}`))
    if (!found) return null
    if (!traces.has(found.file)) traces.set(found.file, new TraceMap(found.map))
    return traces.get(found.file)!
  }
  return (url, line, column) => {
    const trace = traceOf(url)
    if (!trace) return null
    const at = originalPositionFor(trace, { line, column: column - 1 })
    return at.source === null || at.line === null || at.column === null
      ? null
      : { source: at.source, line: at.line, column: at.column + 1, name: at.name }
  }
}

/**
 * Applies the source maps to each frame of a JavaScript stack (V8, Firefox and Safari formats).
 * A frame uses the map of the file that its URL path ends with. A frame with no map, or no
 * mapping at its position, stays as it is.
 */
export function applySourceMaps(stack: string, maps: StackMap[]): string {
  const mapper = positionMapper(maps)
  const original = (url: string, line: string, column: string) => {
    const at = mapper(url, Number(line), Number(column))
    return at ? { where: `${at.source}:${at.line}:${at.column}`, name: at.name } : null
  }
  return stack
    .split('\n')
    .map(text => {
      const v8 = V8.exec(text)
      if (v8) {
        const [, prefix, name, url, line, column] = v8
        const mapped = original(url!, line!, column!)
        if (!mapped) return text
        const fn = mapped.name ?? name
        return fn ? `${prefix}${fn} (${mapped.where})` : `${prefix}${mapped.where}`
      }
      const gecko = GECKO.exec(text)
      if (gecko) {
        const [, name, url, line, column] = gecko
        const mapped = original(url!, line!, column!)
        return mapped ? `${mapped.name ?? name}@${mapped.where}` : text
      }
      return text
    })
    .join('\n')
}

/** Checks an uploaded source map. Gives the problem, or `null` when the map is good. */
export function checkSourceMap(map: string): string | null {
  let doc: unknown
  try {
    doc = JSON.parse(map)
  } catch {
    return 'The map is not JSON'
  }
  const { version, mappings } = (doc ?? {}) as { version?: unknown; mappings?: unknown }
  if (version !== 3 || typeof mappings !== 'string') {
    return 'The map must be a version 3 source map with "mappings"'
  }
  return null
}

/** One frame of a stack, as the replay errors give it. */
export interface StackFrame {
  function: string
  file: string
  line: number
  column: number
}

/** The frames of a JavaScript stack (V8, Firefox and Safari formats), the frame that threw first. */
export function stackFrames(stack: string): StackFrame[] {
  const frames: StackFrame[] = []
  for (const text of stack.split('\n')) {
    const v8 = V8.exec(text)
    const gecko = v8 ? null : GECKO.exec(text)
    if (v8) {
      const [, , name, url, line, column] = v8
      frames.push({
        function: name ?? '',
        file: pathOf(url!).replace(/^\//, ''),
        line: Number(line),
        column: Number(column),
      })
    } else if (gecko) {
      const [, name, url, line, column] = gecko
      frames.push({
        function: name ?? '',
        file: pathOf(url!).replace(/^\//, ''),
        line: Number(line),
        column: Number(column),
      })
    }
  }
  return frames
}

/** The lines of code around a frame: `lines[0]` is line `start`, and `hit` is the frame line. */
export interface CodeContext {
  file: string
  start: number
  hit: number
  lines: string[]
}

/**
 * The 5 lines of original code around the first frame of a minified stack that has a source
 * map with `sourcesContent`: 3 lines before the line of the frame, the line, and 1 line after.
 * `null` when no frame has such a map.
 */
export function codeContext(stack: string, maps: StackMap[]): CodeContext | null {
  for (const frame of stackFrames(stack)) {
    const found = maps.find(m => frame.file === m.file || frame.file.endsWith(`/${m.file}`))
    if (!found) continue
    const trace = new TraceMap(found.map)
    const at = originalPositionFor(trace, { line: frame.line, column: frame.column - 1 })
    if (at.source === null || at.line === null) continue
    const content = trace.sourcesContent?.[trace.resolvedSources.indexOf(at.source)]
    if (typeof content !== 'string') continue
    const all = content.split('\n')
    const start = Math.max(1, at.line - 3)
    const end = Math.min(all.length, at.line + 1)
    return { file: at.source, start, hit: at.line, lines: all.slice(start - 1, end) }
  }
  return null
}
