import '@harnessed-ts/should/register'

import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { it } from 'vitest'
import { parse } from 'yaml'

// The built command, as in refs.test.ts: `pnpm build` runs before the tests.
const bin = fileURLToPath(new URL('../dist/bin.js', import.meta.url))

/** `benchdog collector-config`, run as a process, as a harness. */
class CollectorConfigCommandHarness extends ComponentHarness {
  static create(): CollectorConfigCommandHarness {
    return new CollectorConfigCommandHarness({ driver: 'none' })
  }

  /** The exit code and the output of the command. */
  async run(args: string[]): Promise<{ code: number; output: string }> {
    try {
      const output = execFileSync(process.execPath, [bin, 'collector-config', ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      return { code: 0, output }
    } catch (e) {
      const error = e as { status: number; stderr: string }
      return { code: error.status, output: error.stderr.trim() }
    }
  }

  /** A path in the YAML config that the command prints. */
  async config(args: string[], path: string[]): Promise<unknown> {
    const { output } = await this.run(args)
    return path.reduce<unknown>(
      (value, key) => (value as Record<string, unknown>)?.[key],
      parse(output),
    )
  }
}
Harness({ host: testId('benchdog-cli-collector-config') as Selector })(
  CollectorConfigCommandHarness as abstract new (
    env: EnvConfig,
    parentScope?: readonly Selector[],
  ) => unknown,
  undefined as never,
)

const command = CollectorConfigCommandHarness.create()

const rulesFile = (rules: unknown) => {
  const path = join(mkdtempSync(join(tmpdir(), 'benchdog-rules-')), 'rules.json')
  writeFileSync(path, JSON.stringify(rules))
  return path
}

it('prints the config with the rules of a file', async () => {
  const rules = rulesFile({ redact: [{ id: 'k', keys: ['password'], action: 'mask' }] })
  await command
    .config(
      ['--rules', rules, '--clickhouse', 'tcp://db:9000'],
      ['processors', 'redaction/benchdog_mask', 'blocked_key_patterns'],
    )
    .should.eql(['(?i)^(?:.*\\.)?(?:password)(?:\\..*)?$'])
  await command
    .config(
      ['--rules', rules, '--clickhouse', 'tcp://db:9000'],
      ['exporters', 'clickhouse', 'endpoint'],
    )
    .should.equal('tcp://db:9000')
})

it('takes the rules field of a client payload', async () => {
  const payload = rulesFile({
    flags: {},
    rules: { redact: [{ id: 'k', keys: ['token'], action: 'drop' }] },
  })
  await command
    .config(
      ['--rules', payload],
      ['processors', 'transform/benchdog', 'log_statements', '1', 'statements', '1'],
    )
    .should.equal('delete_matching_keys(log.attributes, "(?i)^(?:.*\\\\.)?(?:token)(?:\\\\..*)?$")')
})

it('sets the sampling and the CORS origins', async () => {
  const args = ['--keep-percent', '25', '--slow-ms', '800', '--cors', 'https://shop.example']
  await command
    .config(args, [
      'processors',
      'tail_sampling',
      'policies',
      '3',
      'probabilistic',
      'sampling_percentage',
    ])
    .should.equal(25)
  await command
    .config(args, ['receivers', 'otlp', 'protocols', 'http', 'cors', 'allowed_origins'])
    .should.eql(['https://shop.example'])
})

it('fails with the message of the compiler', async () => {
  const rules = rulesFile({ salt: 'short', redact: [{ id: 'k', keys: ['id'], action: 'hash' }] })
  await command.run(['--rules', rules]).should.eql({
    code: 2,
    output:
      'The Collector hash (hmac-sha256) needs a salt of 32 bytes or more. The salt has 5 bytes.',
  })
})
