# @benchdog-ts/prisma

A [Benchdog](https://ember-workbench.dev/benchdog/) flag store on Prisma 7: PostgreSQL, MySQL and
SQLite (with Neon, PlanetScale and Turso through their Prisma driver adapters).

1. Copy the models into your Prisma schema folder:
   - PostgreSQL or SQLite: `node_modules/@benchdog-ts/prisma/prisma/benchdog.prisma`
   - MySQL or MariaDB: `node_modules/@benchdog-ts/prisma/prisma/benchdog.mysql.prisma`
2. Make a migration: `prisma migrate dev --name benchdog`.
3. Give your client to the store:

```ts
import { createBenchdog } from '@benchdog-ts/core'
import { PrismaStore } from '@benchdog-ts/prisma'

const benchdog = createBenchdog({
  store: new PrismaStore(prisma),
  environment: 'production',
})
```

Each write is one transaction: the change and its audit entry are saved together. The primary
key `(environment, seq)` of the audit table stops two writers from taking the same place in the
hash chain. The writer that loses tries again.
