import type { Plan } from '../types.js'
import { ExprError } from '../expr.js'
import { cleanupChecklist } from './checklist.js'
import { checkPlan, parsePlanText, planHash } from './load.js'
import type { PlanProblem } from './load.js'
import { UnsupportedError, buildManifest } from './manifest.js'
import type { Manifest, MigrationRef } from './manifest.js'
import {
  railsContractMigration,
  railsExpandMigration,
  railsLedgerMigration,
  railsModelName,
} from './rails.js'

export { LEDGER_TABLES } from './ledger.js'
export type { LedgerColumn, LedgerTable } from './ledger.js'
export { checkPlan, parsePlanText, planHash } from './load.js'
export type { PlanExpressions, PlanProblem } from './load.js'
export { UnsupportedError, buildManifest, dialectOf } from './manifest.js'
export type { Manifest, MigrationRef } from './manifest.js'
export { sameTableStatements } from './statements.js'
export type { ParamStyle, Statement } from './statements.js'
export { cleanupChecklist } from './checklist.js'
export { railsModelName, railsVersion } from './rails.js'
export {
  CAST_TYPES,
  ExprError,
  FUNCTIONS,
  exprColumns,
  parseExpr,
  quoteName,
  renderExpr,
} from '../expr.js'
export type { Dialect, Expr } from '../expr.js'

/** A file that the compiler writes, with its path from the root of the app. */
export interface OutputFile {
  path: string
  content: string
}

export interface CompileOptions {
  /** The time of each new migration version. */
  now?: Date
  /** The version of `ActiveRecord::Migration[...]`. The default is `7.1`. */
  railsVersion?: string
  /** The model of the source table. The default comes from the table name. */
  model?: string
  /** The manifest of the last compile, so that a migration keeps its version. */
  previous?: Manifest | null
  /** The migration versions that the app has. A new migration does not take one of them. */
  taken?: readonly string[]
  /** Also write the contract migration. Do this only for the cleanup PR. */
  contract?: boolean
}

export type CompileResult =
  | { ok: true; plan: Plan; manifest: Manifest; files: OutputFile[]; warnings: string[] }
  | { ok: false; problems: PlanProblem[] }

/** The path of the manifest of a plan, from the root of the app. */
export const manifestPath = (id: string): string => `benchdog/migrate/${id}.lock.json`

const sameRef = (ref: MigrationRef | null | undefined): MigrationRef | null => ref ?? null

/**
 * Compiles a plan: checks it, then writes the manifest, the native migrations and the cleanup
 * checklist. It is deterministic. The same plan and options give the same files.
 */
export function compilePlan(input: string | object, options: CompileOptions = {}): CompileResult {
  const checked = checkPlan(typeof input === 'string' ? parsePlanText(input) : input)
  if (!checked.ok) return checked
  const { plan, expressions } = checked
  if (plan.adapter.migrator !== 'rails') {
    return {
      ok: false,
      problems: [
        {
          code: 'unsupported',
          message: `The compiler does not write ${plan.adapter.migrator} migrations yet.`,
        },
      ],
    }
  }
  const hash = planHash(plan)
  const now = options.now ?? new Date()
  const rails = { railsVersion: options.railsVersion ?? '7.1', now, taken: options.taken ?? [] }
  const previous = options.previous?.id === plan.id ? options.previous : null
  const warnings: string[] = []
  if (previous && previous.planHash !== hash) {
    warnings.push(
      'The plan changed after the last compile. A migration that is past the planned phase must not change.',
    )
  }
  try {
    const expand = railsExpandMigration(plan, hash, rails, sameRef(previous?.migrations.expand))
    const files: OutputFile[] = [{ path: expand.ref.file, content: expand.content }]
    let contractRef = sameRef(previous?.migrations.contract)
    if (options.contract) {
      const contract = railsContractMigration(plan, hash, rails, contractRef)
      contractRef = contract.ref
      files.push({ path: contract.ref.file, content: contract.content })
    }
    const host = {
      model: options.model ?? previous?.host.model ?? railsModelName(plan.source.table),
    }
    const manifest = buildManifest(plan, expressions, host, {
      expand: expand.ref,
      contract: contractRef,
    })
    files.push({ path: manifestPath(plan.id), content: `${JSON.stringify(manifest, null, 2)}\n` })
    files.push({
      path: `benchdog/migrate/${plan.id}.cleanup.md`,
      content: cleanupChecklist(manifest),
    })
    return { ok: true, plan, manifest, files, warnings }
  } catch (error) {
    if (error instanceof ExprError || error instanceof UnsupportedError) {
      return { ok: false, problems: [{ code: error.code, message: error.message }] }
    }
    throw error
  }
}

export interface InitOptions {
  migrator: 'rails'
  now?: Date
  railsVersion?: string
  taken?: readonly string[]
}

/** The files of `benchdog migrate init`: the migration that makes the ledger tables. */
export function initFiles(options: InitOptions): OutputFile[] {
  const ledger = railsLedgerMigration({
    railsVersion: options.railsVersion ?? '7.1',
    now: options.now ?? new Date(),
    taken: options.taken ?? [],
  })
  return [{ path: ledger.ref.file, content: ledger.content }]
}
