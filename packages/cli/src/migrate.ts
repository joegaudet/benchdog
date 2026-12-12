import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { compilePlan, initFiles, manifestPath } from '@benchdog-ts/migrate/compiler'
import type { Manifest } from '@benchdog-ts/migrate/compiler'

export interface MigrateResult {
  /** 0 for success, 1 for a plan with problems. */
  code: number
  output: string
}

export interface MigrateInitOptions {
  dir: string
  migrator: string
  railsVersion?: string
  now?: Date
}

export interface MigrateCompileOptions {
  dir: string
  plan: string
  contract?: boolean
  model?: string
  railsVersion?: string
  /** Check the plan and print the result. Do not write a file. */
  check?: boolean
  now?: Date
}

async function write(dir: string, path: string, content: string): Promise<void> {
  const target = join(dir, path)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, content)
}

/** The Rails version of the app, from `Gemfile.lock`, as `7.1`. */
async function railsVersionOf(dir: string): Promise<string | undefined> {
  try {
    const lock = await readFile(join(dir, 'Gemfile.lock'), 'utf8')
    const match = /^ {4}(?:railties|activerecord) \((\d+)\.(\d+)\./m.exec(lock)
    return match ? `${match[1]}.${match[2]}` : undefined
  } catch {
    return undefined
  }
}

/** The migration versions of the app: the digits at the start of each file in db/migrate. */
async function takenVersions(dir: string): Promise<string[]> {
  try {
    const names = await readdir(join(dir, 'db/migrate'))
    return names.flatMap(name => /^(\d+)_/.exec(name)?.[1] ?? [])
  } catch {
    return []
  }
}

/** `benchdog migrate init`: writes the migration that makes the ledger tables. */
export async function migrateInit(options: MigrateInitOptions): Promise<MigrateResult> {
  if (options.migrator !== 'rails') {
    return { code: 1, output: `The migrator ${options.migrator} is not available yet.\n` }
  }
  try {
    const existing = await readdir(join(options.dir, 'db/migrate'))
    const found = existing.find(name => name.endsWith('_create_benchdog_migrate_ledger.rb'))
    if (found) return { code: 0, output: `The ledger migration is there: db/migrate/${found}\n` }
  } catch {
    // No db/migrate folder yet.
  }
  const railsVersion = options.railsVersion ?? (await railsVersionOf(options.dir))
  const files = initFiles({
    migrator: 'rails',
    taken: await takenVersions(options.dir),
    ...(options.now ? { now: options.now } : {}),
    ...(railsVersion ? { railsVersion } : {}),
  })
  for (const file of files) await write(options.dir, file.path, file.content)
  return { code: 0, output: files.map(file => `wrote ${file.path}\n`).join('') }
}

/** `benchdog migrate compile`: checks a plan and writes its files into the app. */
export async function migrateCompile(options: MigrateCompileOptions): Promise<MigrateResult> {
  const text = await readFile(options.plan, 'utf8')
  // The id of the plan gives the path of the last manifest. Read it with a first compile.
  const first = compilePlan(text, { now: new Date(0) })
  if (!first.ok) {
    const lines = first.problems.map(problem => `  ${problem.code}: ${problem.message}\n`)
    return { code: 1, output: `The plan has problems:\n${lines.join('')}` }
  }
  if (options.check) {
    return {
      code: 0,
      output: `The plan ${first.plan.id} is valid. Hash: ${first.manifest.planHash}\n`,
    }
  }
  let previous: Manifest | null = null
  try {
    previous = JSON.parse(
      await readFile(join(options.dir, manifestPath(first.plan.id)), 'utf8'),
    ) as Manifest
  } catch {
    // The first compile of this plan.
  }
  const railsVersion = options.railsVersion ?? (await railsVersionOf(options.dir))
  const result = compilePlan(text, {
    previous,
    taken: await takenVersions(options.dir),
    ...(options.now ? { now: options.now } : {}),
    ...(options.contract ? { contract: true } : {}),
    ...(options.model ? { model: options.model } : {}),
    ...(railsVersion ? { railsVersion } : {}),
  })
  if (!result.ok) {
    const lines = result.problems.map(problem => `  ${problem.code}: ${problem.message}\n`)
    return { code: 1, output: `The plan has problems:\n${lines.join('')}` }
  }
  for (const file of result.files) await write(options.dir, file.path, file.content)
  const output = [
    ...result.warnings.map(warning => `warning: ${warning}\n`),
    ...result.files.map(file => `wrote ${file.path}\n`),
    `Plan hash: ${result.manifest.planHash}\n`,
  ]
  return { code: 0, output: output.join('') }
}
