import { plan } from '@benchdog-ts/authz'
import type { QueryPlan, Resource } from '@benchdog-ts/authz'
import { filterContract } from '@benchdog-ts/authz-tests'
import type { Column } from 'drizzle-orm'

import { planToDrizzleWhere } from '../src/index.js'

/** The columns of the test table, by reference. */
export interface ResourceColumns {
  id: Column
  tenant: Column
  ownerId: Column
  amount: Column
  team: Column
  archived: Column
  visibility: Column
}

export const RESOURCES_SQL = (types: { text: string; number: string; boolean: string }) =>
  `CREATE TABLE IF NOT EXISTS benchdog_test_resources (id varchar(64) PRIMARY KEY, tenant ${types.text}, owner_id ${types.text}, amount ${types.number}, team ${types.text}, archived ${types.boolean}, visibility ${types.text})`

const text = (x: unknown) => (typeof x === 'string' ? x : null)

/** A row of the test table. */
export const rowOf = (r: Resource) => ({
  id: r.id!,
  tenant: r.tenant ?? null,
  ownerId: text(r.attributes.ownerId),
  amount: typeof r.attributes.amount === 'number' ? r.attributes.amount : null,
  team: text(r.attributes.team),
  archived: typeof r.attributes.archived === 'boolean' ? r.attributes.archived : null,
  visibility: text(r.attributes.visibility),
})

/** Runs the filter cases: `run` stores the rows and gives the ids that the `where` matches. */
export function drizzleFilterContract(
  name: string,
  columns: ResourceColumns,
  run: (
    where: ReturnType<typeof planToDrizzleWhere>,
    rows: ReturnType<typeof rowOf>[],
  ) => Promise<string[]>,
): void {
  filterContract(
    `planToDrizzleWhere (${name})`,
    (c, policy) => plan(policy, c.principal, c.action, c.kind, c.context),
    (p: QueryPlan, resources: Resource[]) =>
      run(
        planToDrizzleWhere(p, {
          'resource.id': columns.id,
          'resource.tenant': columns.tenant,
          'resource.attributes.ownerId': columns.ownerId,
          'resource.attributes.amount': columns.amount,
          'resource.attributes.team': columns.team,
          'resource.attributes.archived': columns.archived,
          'resource.attributes.visibility': columns.visibility,
        }),
        resources.map(rowOf),
      ),
  )
}
