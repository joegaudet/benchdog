---
'@benchdog-ts/kysely': minor
---

Add `@benchdog-ts/kysely`: a flag store on Kysely and PostgreSQL. It passes the store contract,
and it uses the tables of `@benchdog-ts/prisma`. It keeps no session state outside a
transaction, so it runs through a pooler in transaction mode (Neon, Supavisor). Run
`benchdogMigrations` on a direct connection.
