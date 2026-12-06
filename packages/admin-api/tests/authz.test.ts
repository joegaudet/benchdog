import { MemoryGrantStore } from '@benchdog-ts/authz'
import { AUTHZ_ADMIN_POLICY, authzAdminContract } from '@benchdog-ts/authz-tests/admin'
import { contractOptions } from '@benchdog-ts/api-tests/fixture'

import { authzAdmin } from '../src/authz.js'
import { createAdminApi } from '../src/index.js'

authzAdminContract('createAdminApi', async ({ protected: guarded }) => {
  const handle = createAdminApi({
    ...contractOptions(),
    authz: authzAdmin({
      store: new MemoryGrantStore(),
      policy: AUTHZ_ADMIN_POLICY,
      protected: guarded,
    }),
  })
  return {
    baseUrl: 'http://admin.test',
    close: async () => {},
    fetch: (url, init) => handle(new Request(url, init)),
  }
})
