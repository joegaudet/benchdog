import { authzStoreContract, filterContract } from '@benchdog-ts/authz-tests'
import { plan, verifyAuthzAuditChain } from '@benchdog-ts/authz'
import { afterAll, beforeAll } from 'vitest'

import { PrismaAuthzStore, planToPrismaWhere } from '../src/index.js'
import { clientFor, pushSchema } from './clients.js'
import type { Provider } from './clients.js'

/** Runs the authz store contract on one database. Each store starts with empty tables. */
interface ResourceRow {
  id: string
  tenant: string | null
  ownerId: string | null
  amount: number | null
  team: string | null
  archived: boolean | null
  visibility: string | null
}

interface Resources {
  benchdogTestResource: {
    deleteMany(): Promise<unknown>
    createMany(args: { data: ResourceRow[] }): Promise<unknown>
    findMany(args: {
      where: Record<string, unknown>
      select: { id: true }
    }): Promise<{ id: string }[]>
  }
}

const FIELDS = {
  'resource.id': 'id',
  'resource.tenant': 'tenant',
  'resource.attributes.ownerId': 'ownerId',
  'resource.attributes.amount': 'amount',
  'resource.attributes.team': 'team',
  'resource.attributes.archived': 'archived',
  'resource.attributes.visibility': 'visibility',
}

const text = (x: unknown) => (typeof x === 'string' ? x : null)

interface Resettable {
  benchdogAuthzGrant: { deleteMany(): Promise<unknown> }
  benchdogAuthzRole: { deleteMany(): Promise<unknown> }
  benchdogAuthzAuditEntry: { deleteMany(): Promise<unknown> }
}

export function prismaStoreContract(provider: Provider, url: string): void {
  const prisma = clientFor(provider, url)
  // Each generated client has these models; the union of the three clients does not show it.
  const tables: Resettable = prisma
  beforeAll(() => pushSchema(provider, url))
  afterAll(() => prisma.$disconnect())
  authzStoreContract(
    `PrismaAuthzStore (${provider})`,
    async () => {
      await tables.benchdogAuthzGrant.deleteMany()
      await tables.benchdogAuthzRole.deleteMany()
      await tables.benchdogAuthzAuditEntry.deleteMany()
      return new PrismaAuthzStore(prisma)
    },
    verifyAuthzAuditChain,
  )
  const resources: Resources = prisma
  filterContract(
    `planToPrismaWhere (${provider})`,
    (c, policy) => plan(policy, c.principal, c.action, c.kind, c.context),
    async (p, rows) => {
      await resources.benchdogTestResource.deleteMany()
      await resources.benchdogTestResource.createMany({
        data: rows.map(r => ({
          id: r.id!,
          tenant: r.tenant ?? null,
          ownerId: text(r.attributes.ownerId),
          amount: typeof r.attributes.amount === 'number' ? r.attributes.amount : null,
          team: text(r.attributes.team),
          archived: typeof r.attributes.archived === 'boolean' ? r.attributes.archived : null,
          visibility: text(r.attributes.visibility),
        })),
      })
      const where = planToPrismaWhere(p, FIELDS)
      return (await resources.benchdogTestResource.findMany({ where, select: { id: true } })).map(
        r => r.id,
      )
    },
  )
}
