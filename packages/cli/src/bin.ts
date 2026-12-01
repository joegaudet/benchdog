#!/usr/bin/env node
import { parseArgs } from 'node:util'

import { findReferences, flagKeys } from './index.js'

const HELP = `benchdog: the Benchdog command line

  benchdog refs --flags <flagset.json> [--dir <path>] [--check]
      Finds each flag key in the code. --check fails when a flag is not used in code.
      Get a flag set from the API: GET /benchdog/api/environments/<env>/flags

  benchdog audit-verify --api <url> --env <name> [--token <token>]
      Checks the audit hash chain of an environment through the API.
`

const fail = (message: string): never => {
  process.stderr.write(`${message}\n`)
  process.exit(2)
}

async function refs(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: {
      flags: { type: 'string' },
      dir: { type: 'string', default: '.' },
      check: { type: 'boolean' },
    },
  })
  if (!values.flags) fail('refs needs --flags <flagset.json>')
  const keys = await flagKeys(values.flags!)
  const found = await findReferences(values.dir!, keys)
  let unused = 0
  for (const key of keys) {
    const list = found[key]!
    if (list.length === 0) {
      unused++
      process.stdout.write(`${key}  not used in code\n`)
    } else {
      process.stdout.write(`${key}  ${list.length} reference${list.length === 1 ? '' : 's'}\n`)
      for (const r of list) process.stdout.write(`    ${r.file}:${r.line}  ${r.text}\n`)
    }
  }
  if (values.check && unused > 0) process.exit(1)
}

async function auditVerify(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: { api: { type: 'string' }, env: { type: 'string' }, token: { type: 'string' } },
  })
  if (!values.api || !values.env) fail('audit-verify needs --api <url> and --env <name>')
  const response = await fetch(
    `${values.api!.replace(/\/$/, '')}/environments/${values.env}/audit/verify`,
    {
      headers: values.token ? { authorization: `Bearer ${values.token}` } : {},
    },
  )
  if (!response.ok) fail(`The API answered ${response.status}`)
  const result = (await response.json()) as { valid: boolean; seq?: number; error?: string }
  if (result.valid) {
    process.stdout.write(`The audit chain of ${values.env} is valid.\n`)
  } else {
    process.stdout.write(
      `The audit chain of ${values.env} is broken at entry ${result.seq}: ${result.error}.\n`,
    )
    process.exit(1)
  }
}

const [command, ...rest] = process.argv.slice(2)
if (command === 'refs') await refs(rest)
else if (command === 'audit-verify') await auditVerify(rest)
else process.stdout.write(HELP)
