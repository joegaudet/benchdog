// Generates one Prisma client for each database from the shipped schema files (and a test
// model), so that the
// tests use the same models that an app copies. The output is in tests/.generated/ (not in git).
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const providers = {
  postgresql: 'benchdog-authz.prisma',
  mysql: 'benchdog-authz.mysql.prisma',
  sqlite: 'benchdog-authz.prisma',
}

for (const [provider, models] of Object.entries(providers)) {
  const dir = `${root}tests/.generated/${provider}`
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(`${dir}/schema`, { recursive: true })
  writeFileSync(
    `${dir}/schema/schema.prisma`,
    `generator client {\n  provider = "prisma-client"\n  output   = "../client"\n}\n\ndatasource db {\n  provider = "${provider}"\n}\n`,
  )
  copyFileSync(`${root}prisma/${models}`, `${dir}/schema/${models}`)
  // A host model for the filter tests.
  copyFileSync(`${root}tests/resources.prisma`, `${dir}/schema/resources.prisma`)
  execFileSync('pnpm', ['exec', 'prisma', 'generate', '--schema', `${dir}/schema`], {
    cwd: root,
    env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
}
console.log(`Generated Prisma test clients: ${Object.keys(providers).join(', ')}`)
