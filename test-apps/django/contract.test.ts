import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import { CONTRACT_FIXTURE, adminApiContract } from '@benchdog-ts/api-tests'
import type { Host } from '@benchdog-ts/api-tests'

const root = fileURLToPath(new URL('../../', import.meta.url))

/** The Python of a uv project. One `uv run` for each host is too slow, so find it once. */
const python = (project: string): string =>
  execFileSync(
    'uv',
    ['run', '--project', `${root}${project}`, 'python', '-c', 'import sys; print(sys.executable)'],
    { encoding: 'utf8' },
  ).trim()

/** Starts a Python server. It prints its port on the first line of its output. */
function serve(command: string, args: string[], mount: string): Promise<Host> {
  const child = spawn(command, args, {
    env: { ...process.env, BENCHDOG_CONTRACT_FIXTURE: JSON.stringify(CONTRACT_FIXTURE) },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = new Promise<void>(done => child.once('exit', () => done()))
  return new Promise((resolve, reject) => {
    child.once('exit', code => reject(new Error(`The server stopped with code ${code}`)))
    createInterface({ input: child.stdout }).once('line', port =>
      resolve({
        baseUrl: `http://127.0.0.1:${port.trim()}${mount}`,
        close: async () => {
          child.kill()
          await exited
        },
      }),
    )
  })
}

const core = python('python/benchdog')
adminApiContract('Python handler', () =>
  serve(core, [`${root}python/benchdog/tests/contract_server.py`], ''),
)
