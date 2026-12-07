import { execFileSync } from 'node:child_process'
import { isAbsolute, relative, resolve, sep } from 'node:path'

/** Options for {@link codeTelemetry}. */
export interface CodeCommandOptions {
  /** The admin API URL, for example `https://shop.example/benchdog/api`. */
  api: string
  environment: string
  /** `<file>` or `<file>:<line>`. An absolute path is made relative to the git root. */
  target: string
  /** 1, 7 or 14. */
  days: number
  /** Print the response of `GET /observe/code`. */
  json: boolean
  token?: string
  /** The folder of the command. Default: the current folder. */
  cwd?: string
  /** Runs git with the arguments, and gives its output. */
  git?: (args: string[]) => string
  fetch?: typeof globalThis.fetch
}

interface Line {
  line: number
  function: string
  service: string
  spans: number
  p95Ms: number
  errors: number
  issues: string[]
  logs: Record<string, number>
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The empty text of the Code page (FR-18). */
const NONE = (days: number) =>
  `No spans, errors or logs from this file in the last ${days} days. Code origin needs SDK 0.7 or later.`

/**
 * `benchdog code <file>[:<line>]` (FR-19): the telemetry of a file or a line, and the link of the
 * Code page. Gives the text to print and the exit code: 2 for a path outside the git root.
 */
export async function codeTelemetry(
  options: CodeCommandOptions,
): Promise<{ code: number; output: string }> {
  const git =
    options.git ??
    ((args: string[]) => execFileSync('git', args, { cwd: options.cwd, encoding: 'utf8' }))
  const match = /^(.*?)(?::(\d+))?$/.exec(options.target.trim())
  let file = match?.[1] ?? options.target
  const line = match?.[2] ? Number(match[2]) : undefined
  if (isAbsolute(file)) {
    let root: string
    try {
      root = git(['rev-parse', '--show-toplevel']).trim()
    } catch {
      return { code: 2, output: `${file} is absolute, and the folder is not in a git repository\n` }
    }
    const rel = relative(root, resolve(file))
    if (rel.startsWith('..') || isAbsolute(rel)) {
      return { code: 2, output: `${file} is outside the git root ${root}\n` }
    }
    file = rel.split(sep).join('/')
  }

  const send = options.fetch ?? globalThis.fetch
  const base = options.api.replace(/\/$/, '')
  const headers = options.token ? { authorization: `Bearer ${options.token}` } : undefined
  const q = new URLSearchParams({
    environment: options.environment,
    file,
    days: String(options.days),
  })
  const response = await send(`${base}/observe/code?${q}`, headers ? { headers } : {})
  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as { title?: string }
    return {
      code: 1,
      output: `The API answered ${response.status} ${problem.title ?? ''}`.trim() + '\n',
    }
  }
  const data = (await response.json()) as { file: string; service: string; lines: Line[] }
  if (options.json) return { code: 0, output: `${JSON.stringify(data, null, 2)}\n` }

  const lines = line === undefined ? data.lines : data.lines.filter(l => l.line === line)
  if (!lines.length) return { code: 0, output: `${NONE(options.days)}\n` }

  const dashboard = `${base.replace(/\/api$/, '')}/#/code?file=${encodeURIComponent(file)}${line === undefined ? '' : `&line=${line}`}`
  const out: string[] = []
  if (line !== undefined) {
    const l = lines[0]!
    out.push(
      `${file}:${line} ${l.function} (${l.service || data.service}, last ${options.days} days)`,
    )
    if (l.errors) {
      const to = Date.now()
      const iq = new URLSearchParams({
        environment: options.environment,
        from: new Date(to - options.days * 86_400_000).toISOString(),
        to: new Date(to + 1).toISOString(),
      })
      const issues = (await (
        await send(`${base}/observe/issues?${iq}`, headers ? { headers } : {})
      ).json()) as {
        issues?: { fingerprint: string; type: string; message: string }[]
      }
      const names = l.issues
        .map(fp => issues.issues?.find(i => i.fingerprint === fp))
        .filter(Boolean)
        .map(i => `${i!.type}: ${i!.message}`)
      out.push(
        `${plural(l.errors, 'error')} in ${plural(l.issues.length, 'issue')}${names.length ? `: ${names.join(', ')}` : ''}`,
      )
    }
    const logs = Object.values(l.logs).reduce((a, b) => a + b, 0)
    out.push(`${plural(l.spans, 'span')}, ${plural(logs, 'log')}`)
  } else {
    out.push(`${file} (${data.service}, last ${options.days} days)`)
    for (const l of lines) {
      const logs = Object.values(l.logs).reduce((a, b) => a + b, 0)
      const p95 = l.spans ? ` (p95 ${Math.round(l.p95Ms)} ms)` : ''
      out.push(
        `  ${l.line} ${l.function}: ${plural(l.spans, 'span')}${p95}, ${plural(l.errors, 'error')}, ${plural(logs, 'log')}`,
      )
    }
  }
  out.push(dashboard)
  return { code: 0, output: `${out.join('\n')}\n` }
}
