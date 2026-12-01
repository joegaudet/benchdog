import { storeContract } from '@benchdog-ts/store-tests'

import { MemoryStore } from '../src/index.js'

storeContract('MemoryStore', () => new MemoryStore())
