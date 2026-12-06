import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { prismaStoreContract } from './store.js'

prismaStoreContract(
  'sqlite',
  `file:${join(mkdtempSync(join(tmpdir(), 'benchdog-authz-prisma-')), 'test.db')}`,
)
