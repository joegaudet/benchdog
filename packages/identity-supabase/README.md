# @benchdog-ts/identity-supabase

Supabase Auth identity for `@benchdog-ts/authz`, on `@benchdog-ts/identity-oidc`.

```ts
import { fromSupabaseClaims, supabaseIdentity } from '@benchdog-ts/identity-supabase'

const identity = supabaseIdentity({ url: 'https://abc.supabase.co' })
const principal = await identity.principalFrom(fromSupabaseClaims(await supabase.auth.getClaims()))
```

- Supabase has no organizations. `tenant` comes from `app_metadata.tenant` and `roles` from
  `app_metadata.roles` (the user cannot change `app_metadata`).
- `attributes.amr` is the method of each `amr` item, and `attributes.aal` is `aal`.
- The token check uses the JWKS of the project (asymmetric signing keys). A project that still
  uses the shared HS256 secret must use `getClaims()` and `fromSupabaseClaims`.
