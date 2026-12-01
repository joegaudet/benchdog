import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { storeContract } from '@benchdog-ts/store-tests'
import { afterAll, beforeAll } from 'vitest'

import { PrismaStore } from '../src/index.js'
import { clientFor, pushSchema } from './clients.js'

const url = `file:${join(mkdtempSync(join(tmpdir(), 'benchdog-prisma-')), 'test.db')}`
const prisma = clientFor('sqlite', url)

beforeAll(() => pushSchema('sqlite', url))
afterAll(() => prisma.$disconnect())

storeContract('PrismaStore (SQLite)', () => new PrismaStore(prisma))
