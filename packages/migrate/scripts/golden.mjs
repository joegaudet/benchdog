// Writes the expected files of spec/vectors/migrate/compile/ from the built compiler. Read
// the diff before you commit it: these files are the contract of the runtimes.
//   pnpm --filter @benchdog-ts/migrate build && node packages/migrate/scripts/golden.mjs
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { compilePlan, initFiles } from '../dist/compiler/index.js'

export const NOW = new Date('2026-12-12T07:00:00Z')
const root = new URL('../../../spec/vectors/migrate/compile/', import.meta.url)

for (const name of readdirSync(root, { withFileTypes: true })) {
  if (!name.isDirectory() || name.name === 'init') continue
  const dir = new URL(`${name.name}/`, root)
  const plan = readFileSync(new URL('plan.yaml', dir), 'utf8')
  const result = compilePlan(plan, { now: NOW, contract: true })
  if (!result.ok) throw new Error(`${name.name}: ${JSON.stringify(result.problems)}`)
  rmSync(new URL('expected/', dir), { recursive: true, force: true })
  for (const file of result.files) {
    const target = new URL(`expected/${file.path}`, dir)
    mkdirSync(dirname(target.pathname), { recursive: true })
    writeFileSync(target, file.content)
  }
}
for (const file of initFiles({ migrator: 'rails', now: NOW })) {
  const target = new URL(`init/rails/${file.path}`, root)
  mkdirSync(dirname(target.pathname), { recursive: true })
  writeFileSync(target, file.content)
}
