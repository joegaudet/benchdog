---
'@benchdog-ts/authz': minor
'@benchdog-ts/express': minor
'@benchdog-ts/fastify': minor
'@benchdog-ts/hono': minor
'@benchdog-ts/nestjs': minor
'@benchdog-ts/next': minor
'@benchdog-ts/remix': minor
---

Add the `./authz` subpath to the TS host packages: Express, Fastify and Hono middleware
(`authz`, `can`, `requirePrincipal`, `scope`), a NestJS guard with `@Can()` and
`@Authenticated()`, Next.js route handler and server action helpers, and Remix loader and
action helpers. `@benchdog-ts/authz` gets `authorize` and `deniedBody`, the shared check.
