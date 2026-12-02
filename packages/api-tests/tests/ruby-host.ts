import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

import { CONTRACT_FIXTURE } from '../src/index.js'
import type { Host } from '../src/index.js'

/** `scripts/ruby-check.sh` sets this. A plain `pnpm test` has no Ruby bundle. */
export const RUBY_CONTRACT = process.env.BENCHDOG_RUBY_CONTRACT === '1'

const repoPath = (path: string) =>
  fileURLToPath(new URL(`../../../${path}`, import.meta.url))

/**
 * Starts a Ruby server for one host: `bundle exec ruby <script>` in `dir`. The script reads the
 * fixture from `BENCHDOG_CONTRACT_FIXTURE`, serves on a free port, and prints `port <n>`.
 */
export const rubyHost = (dir: string, script: string, mount: string) => (): Promise<Host> =>
  new Promise((resolve, reject) => {
    const child = spawn('bundle', ['exec', 'ruby', script], {
      cwd: repoPath(dir),
      env: { ...process.env, BENCHDOG_CONTRACT_FIXTURE: JSON.stringify(CONTRACT_FIXTURE) },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    child.once('error', reject)
    child.once('exit', code => reject(new Error(`The Ruby server stopped with code ${code}`)))
    createInterface({ input: child.stdout }).on('line', line => {
      const port = /^port (\d+)$/.exec(line)?.[1]
      if (!port) return
      resolve({
        baseUrl: `http://127.0.0.1:${port}${mount}`,
        close: () =>
          new Promise<void>(done => {
            child.once('exit', () => done())
            child.kill()
          }),
      })
    })
  })
