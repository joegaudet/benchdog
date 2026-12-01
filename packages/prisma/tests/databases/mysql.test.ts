import { storeContract } from '@benchdog-ts/store-tests'
import { afterAll, beforeAll } from 'vitest'

import { PrismaStore } from '../../src/index.js'
import { clientFor, pushSchema, requiredUrl } from '../clients.js'

const url = requiredUrl('BENCHDOG_TEST_MYSQL_URL')
const prisma = clientFor('mysql', url)

beforeAll(() => pushSchema('mysql', url))
afterAll(() => prisma.$disconnect())

storeContract('PrismaStore (MySQL)', () => new PrismaStore(prisma))
