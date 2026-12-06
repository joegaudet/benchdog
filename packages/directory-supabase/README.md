# @benchdog-ts/directory-supabase

The Supabase Auth admin API as a directory for the Authz admin API
(`@benchdog-ts/admin-api/authz`).

```ts
import { supabaseDirectory } from '@benchdog-ts/directory-supabase'

const directory = supabaseDirectory({
  url: 'https://abc.supabase.co',
  serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
})
const authz = authzAdmin({ store, policy, directory })
```

- The service role key bypasses row level security. Keep it on the server.
- `invite` sends the Supabase invite email. `block` bans the user for a long time, and
  `unblock` removes the ban.
- The roles and the tenant are in `app_metadata` (`roles`, `tenant`). `setIdpRoles` writes them.
  The claim mapper of `@benchdog-ts/identity-supabase` reads them.
