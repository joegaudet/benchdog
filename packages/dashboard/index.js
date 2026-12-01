// The path of the built dashboard. A host serves these files at its mount path.
import { fileURLToPath } from 'node:url'

export const dashboardDir = fileURLToPath(new URL('./dist/', import.meta.url))
