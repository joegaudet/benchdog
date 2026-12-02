# Prisma

The Prisma store keeps the flags, the segments and the audit log in your own database.

## Setup

1. Copy `node_modules/@benchdog-ts/prisma/prisma/benchdog.prisma` (or
   `benchdog.mysql.prisma`) into your Prisma schema folder.
2. Make a migration.
3. Give your client to the store.

```ts
import { PrismaStore } from '@benchdog-ts/prisma'

const store = new PrismaStore(prisma)
```

## Writes

Each write is one transaction: the change and its audit entry. When two writers conflict, the
store tries the write again (`maxRetries`). PostgreSQL, MySQL and SQLite pass the same store
contract.

## Tests and scripts

`MemoryStore` from `@benchdog-ts/core` keeps the flags in memory. It passes the same contract.
