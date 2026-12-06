import { ownDatabase, requiredUrl } from '../clients.js'
import { prismaStoreContract } from '../store.js'

prismaStoreContract('postgresql', ownDatabase(requiredUrl('BENCHDOG_TEST_POSTGRES_URL')))
