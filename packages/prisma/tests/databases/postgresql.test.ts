import { storeContract } from '@benchdog-ts/store-tests'
import { afterAll, beforeAll } from 'vitest'

import { PrismaStore } from '../../src/index.js'
import { clientFor, pushSchema, requiredUrl } from '../clients.js'

const url = requiredUrl('BENCHDOG_TEST_POSTGRES_URL')
const prisma = clientFor('postgresql', url)

beforeAll(() => pushSchema('postgresql', url))
afterAll(() => prisma.$disconnect())

storeContract('PrismaStore (PostgreSQL)', () => new PrismaStore(prisma))
