import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import { CONTRACT_FIXTURE } from '@benchdog-ts/api-tests'
import { authzHostContract } from '@benchdog-ts/authz-tests/host'
import type { AuthzHost } from '@benchdog-ts/authz-tests/host'

// The authz host contract (A11) against the Python hosts. Each host serves the routes of
// `authzHostContract` with the fixture of `benchdog_authz.host_contract`.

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
  script: string,
  mount: string,
  env: Record<string, string> = {},
): Promise<AuthzHost> {
  const child = spawn(command, [script], {
    env: { ...process.env, ...env },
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

/** The Django test project, with a new SQLite database. */
const django = (mount: string) => async (): Promise<AuthzHost> => {
  const dir = mkdtempSync(join(tmpdir(), 'benchdog-django-authz-'))
  const host = await serve(
    python('python/benchdog-django'),
    `${root}test-apps/django/serve.py`,
    mount,
    {
      BENCHDOG_CONTRACT_FIXTURE: JSON.stringify(CONTRACT_FIXTURE),
      BENCHDOG_TEST_DB: join(dir, 'db.sqlite3'),
    },
  )
  return {
    ...host,
    close: async () => {
      await host.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

authzHostContract('Django', django('/authz'))
authzHostContract('Django REST framework', django('/authz/drf'))

const fastapi = python('python/benchdog-fastapi')
authzHostContract('FastAPI', () =>
  serve(fastapi, `${root}python/benchdog-fastapi/tests/contract_server.py`, ''),
)

const flask = python('python/benchdog-flask')
authzHostContract('Flask', () =>
  serve(flask, `${root}python/benchdog-flask/tests/contract_server.py`, ''),
)
