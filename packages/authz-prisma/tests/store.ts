import { authzStoreContract } from '@benchdog-ts/authz-tests'
import { verifyAuthzAuditChain } from '@benchdog-ts/authz'
import { afterAll, beforeAll } from 'vitest'

import { PrismaAuthzStore } from '../src/index.js'
import { clientFor, pushSchema } from './clients.js'
import type { Provider } from './clients.js'

/** Runs the authz store contract on one database. Each store starts with empty tables. */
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
}
