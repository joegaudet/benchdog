import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll } from 'vitest'

import { CONTRACT_FIXTURE } from '../src/index.js'
import type { Host } from '../src/index.js'

/** `scripts/ruby-check.sh` sets this. A plain `pnpm test` has no Ruby bundle. */
export const RUBY_CONTRACT = process.env.BENCHDOG_RUBY_CONTRACT === '1'

const start = (dir: string, script: string) =>
  new Promise<{ origin: string; child: ChildProcess }>((resolve, reject) => {
    const child = spawn('bundle', ['exec', 'ruby', script], {
      cwd: fileURLToPath(new URL(`../../../${dir}`, import.meta.url)),
      env: { ...process.env, BENCHDOG_CONTRACT_FIXTURE: JSON.stringify(CONTRACT_FIXTURE) },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    child.once('error', reject)
    child.once('exit', code => reject(new Error(`The Ruby server stopped with code ${code}`)))
    createInterface({ input: child.stdout! }).on('line', line => {
      const port = /^port (\d+)$/.exec(line)?.[1]
      if (port) resolve({ origin: `http://127.0.0.1:${port}`, child })
    })
  })

/**
 * The hosts of one Ruby server: `bundle exec ruby <script>` in `dir`. The script reads the fixture
 * from `BENCHDOG_CONTRACT_FIXTURE`, serves on a free port, and prints `port <n>`. A Ruby boot is
 * slow, so the file has one server, and each host calls `POST /contract/reset` on it. The reset
 * empties the store and makes a new admin API. The boot is in `beforeAll`, with its own time
 * limit, so a slow machine does not fail the first test.
 */
export function rubyHost(dir: string, script: string, mount: string): () => Promise<Host> {
  let server: ReturnType<typeof start> | undefined
  beforeAll(async () => {
    server = start(dir, script)
    await server
  }, 120_000)
  afterAll(async () => {
    const running = await server
    if (!running || running.child.exitCode !== null) return
    await new Promise(done => {
      running.child.removeAllListeners('exit')
      running.child.once('exit', done)
      running.child.kill()
    })
  })
  return async () => {
    if (!server) throw new Error('beforeAll did not start the Ruby server')
    const { origin } = await server
    const reset = await fetch(`${origin}/contract/reset`, { method: 'POST' })
    if (!reset.ok) throw new Error(`The reset gave ${reset.status}`)
    return { baseUrl: `${origin}${mount}`, close: async () => {} }
  }
}
