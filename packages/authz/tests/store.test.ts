import { authzStoreContract } from '@benchdog-ts/authz-tests'

import { MemoryGrantStore, verifyAuthzAuditChain } from '../src/index.js'

authzStoreContract('MemoryGrantStore', async () => new MemoryGrantStore(), verifyAuthzAuditChain)
