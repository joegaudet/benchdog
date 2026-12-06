---
'@benchdog-ts/authz': minor
'@benchdog-ts/react': minor
'@benchdog-ts/vue': minor
'@benchdog-ts/svelte': minor
'@benchdog-ts/ember': minor
---

Add the `./authz` subpath to the front-end packages: React (`AuthzProvider`, `useCan`, `<Can>`),
Vue (`createAuthzPlugin`, `useCan`, `<Can>`), Svelte (`can` and `principal` stores) and Ember
(the `authz` service, the `can` helper, `<Can>` and `requireCan`). `@benchdog-ts/authz` gets
`decisionsFor` (on the server) and `AuthzClient` (in the browser).
