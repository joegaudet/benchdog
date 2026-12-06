import { ownDatabase, requiredUrl } from '../clients.js'
import { prismaStoreContract } from '../store.js'

prismaStoreContract('mysql', ownDatabase(requiredUrl('BENCHDOG_TEST_MYSQL_URL')))
