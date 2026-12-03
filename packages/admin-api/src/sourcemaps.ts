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

/**
 * Applies the source maps to each frame of a JavaScript stack (V8, Firefox and Safari formats).
 * A frame uses the map of the file that its URL path ends with. A frame with no map, or no
 * mapping at its position, stays as it is.
 */
export function applySourceMaps(stack: string, maps: StackMap[]): string {
  const traces = new Map<string, TraceMap>()
  const traceOf = (url: string): TraceMap | null => {
    const path = pathOf(url)
    const found = maps.find(m => path === m.file || path.endsWith(`/${m.file}`))
    if (!found) return null
    if (!traces.has(found.file)) traces.set(found.file, new TraceMap(found.map))
    return traces.get(found.file)!
  }
  const original = (url: string, line: string, column: string) => {
    const trace = traceOf(url)
    if (!trace) return null
    const at = originalPositionFor(trace, { line: Number(line), column: Number(column) - 1 })
    return at.source === null || at.line === null || at.column === null
      ? null
      : { where: `${at.source}:${at.line}:${at.column + 1}`, name: at.name }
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
