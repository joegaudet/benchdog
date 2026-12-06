import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
function serve(
  command: string,
  args: string[],
  mount: string,
  env: Record<string, string> = {},
): Promise<Host> {
  const child = spawn(command, args, {
    env: { ...process.env, ...env, BENCHDOG_CONTRACT_FIXTURE: JSON.stringify(CONTRACT_FIXTURE) },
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

const django = python('python/benchdog-django')
adminApiContract('Django', async () => {
  // Each host has a new SQLite database, so each host has an empty store.
  const dir = mkdtempSync(join(tmpdir(), 'benchdog-django-'))
  const host = await serve(django, [`${root}test-apps/django/serve.py`], '/benchdog/api', {
    BENCHDOG_TEST_DB: join(dir, 'db.sqlite3'),
  })
  return {
    ...host,
    close: async () => {
      await host.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
})

const fastapi = python('python/benchdog-fastapi')
adminApiContract('FastAPI', async () => {
  // Each host has a new SQLite database, so each host has an empty store.
  const dir = mkdtempSync(join(tmpdir(), 'benchdog-fastapi-'))
  const host = await serve(
    fastapi,
    [`${root}python/benchdog-fastapi/tests/admin_api_server.py`],
    '/benchdog/api',
    { BENCHDOG_TEST_DB: join(dir, 'db.sqlite3') },
  )
  return {
    ...host,
    close: async () => {
      await host.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
})
