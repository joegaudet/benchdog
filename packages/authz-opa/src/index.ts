import { planFromRows } from '@benchdog-ts/authz'
import type {
  Condition,
  Context,
  Decision,
  DecisionRow,
  Policy,
  PolicyEngine,
  Principal,
  Resource,
} from '@benchdog-ts/authz'

import { conditionFromCompile } from './compile.js'
import type { CompileResult } from './compile.js'
import { compileRego } from './rego.js'

export { conditionFromCompile } from './compile.js'
export type { CompileResult, Expr, SupportRule, Term } from './compile.js'
export { compileRego, regoModule } from './rego.js'

export interface OpaEngineOptions {
  /** The OPA server, for example `http://127.0.0.1:8181`. */
  url: string
  /** The Rego package. Default: `benchdog.authz`. */
  packageName?: string
  /**
   * When true (the default), the engine puts the generated module on the server with
   * `PUT /v1/policies`. Set false when a bundle loads the module (`regoModule`).
   */
  upload?: boolean
  /** The fetch function. Default: the global `fetch`. */
  fetch?: typeof fetch
  /** Extra headers, for example `Authorization` for an OPA with token authentication. */
  headers?: Record<string, string>
}

interface Row {
  step: DecisionRow['step']
  name: string
}

/**
 * The OPA engine adapter. The default model (SPEC 11.5) is a Rego package, made from the
 * policy. A check reads `decision`. A plan reads `rows`, and gets the condition of each rule
 * from OPA partial evaluation with `input.resource` unknown (SPEC 11.7).
 */
export function opaEngine(policy: Policy, options: OpaEngineOptions): PolicyEngine {
  const packageName = options.packageName ?? 'benchdog.authz'
  const { module, names } = compileRego(policy, packageName)
  const base = options.url.replace(/\/$/, '')
  const request = options.fetch ?? fetch
  const headers = { 'content-type': 'application/json', ...options.headers }

  async function call<T>(method: string, path: string, body: string): Promise<T> {
    const response = await request(`${base}${path}`, { method, headers, body })
    if (!response.ok) throw new Error(`OPA: ${method} ${path} gave ${response.status}.`)
    return (await response.json()) as T
  }

  const ready: Promise<void> =
    options.upload === false
      ? Promise.resolve()
      : (async () => {
          const response = await request(
            `${base}/v1/policies/${packageName.replaceAll('.', '/')}`,
            {
              method: 'PUT',
              headers: { ...headers, 'content-type': 'text/plain' },
              body: module,
            },
          )
          if (!response.ok)
            throw new Error(
              `OPA: the module upload gave ${response.status}: ${await response.text()}`,
            )
        })()

  const data = async <T>(rule: string, input: unknown): Promise<T> => {
    await ready
    const got = await call<{ result?: T }>(
      'POST',
      `/v1/data/${packageName.replaceAll('.', '/')}/${rule}`,
      JSON.stringify({ input }),
    )
    if (got.result === undefined) throw new Error(`OPA: no decision from ${packageName}.${rule}.`)
    return got.result
  }

  const inputOf = (p: Principal, action: string, kind: string, ctx: Context) => ({
    principal: p,
    action,
    kind,
    context: ctx,
  })

  async function check(
    p: Principal,
    action: string,
    r: Resource,
    ctx: Context = {},
  ): Promise<Decision> {
    return data<Decision>('decision', { ...inputOf(p, action, r.kind, ctx), resource: r })
  }

  async function ruleCondition(rule: string, p: Principal, ctx: Context): Promise<Condition> {
    const compiled = await call<CompileResult>(
      'POST',
      '/v1/compile',
      JSON.stringify({
        query: `data.${packageName}.${names.when.get(rule)!}`,
        input: { principal: p, context: ctx },
        unknowns: ['input.resource'],
      }),
    )
    return conditionFromCompile(compiled)
  }

  return {
    check,
    checkMany: (p, checks, ctx) =>
      Promise.all(checks.map(c => check(p, c.action, c.resource, ctx))),
    async plan(p, action, kind, ctx = {}) {
      const rows: DecisionRow[] = []
      for (const row of await data<Row[]>('rows', inputOf(p, action, kind, ctx))) {
        const rule = row.step === 'deny' || row.step === 'allow'
        rows.push({
          ...row,
          allow: row.step !== 'deny',
          when: rule ? await ruleCondition(row.name, p, ctx) : true,
        })
      }
      return planFromRows(rows, p, ctx)
    },
  }
}
