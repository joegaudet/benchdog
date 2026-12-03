import { MemoryObserveStore } from '../src/index.js'
import { observeStoreContract } from './contract.js'

observeStoreContract('MemoryObserveStore', async () => {
  const store = new MemoryObserveStore()
  return {
    store,
    async ingest({ logs, traces }) {
      store.ingestLogs(logs)
      store.ingestTraces(traces)
    },
  }
})
