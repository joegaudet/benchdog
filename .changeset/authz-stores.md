---
'@benchdog-ts/authz': minor
'@benchdog-ts/authz-prisma': minor
'@benchdog-ts/authz-drizzle': minor
---

Add the authz stores: `AuthzStore` (grants, dashboard roles and the authz audit chain of SPEC
11.10) with `MemoryGrantStore`, `PrismaAuthzStore` (`@benchdog-ts/authz-prisma`) and the
Drizzle stores for PostgreSQL, MySQL and SQLite (`@benchdog-ts/authz-drizzle`).
