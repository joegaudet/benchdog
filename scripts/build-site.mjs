// Puts the website together in _site/: docs/site (the landing page, and the guide that
// `pnpm guide:build` writes into docs/site/guide), the built dashboard in demo mode at
// _site/demo/ and the Jig stories at _site/stories/. In demo mode the dashboard runs the real
// admin API on a store in memory in the browser. Run `pnpm build`, `pnpm guide:build` and
// `pnpm stories:build` first. pages.yml then writes the skillsaw knowledge base (the plan and the
// spec) to _site/docs/ as one bundle, with `skillsaw publish tree`.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const META = /<meta name="benchdog-api" content="[^"]*"\s*\/?>/

/** The dashboard's index.html, with the API set to the in-browser demo. */
export function demoIndex(html) {
  if (!META.test(html)) throw new Error('index.html has no benchdog-api meta tag')
  return html.replace(META, '<meta name="benchdog-api" content="demo:memory" />')
}

/** The builds that the site needs and that are not there, as messages. */
export function missingParts(exists, root = '') {
  return [
    [`${root}packages/dashboard/dist/index.html`, 'Run pnpm build first: no dashboard build'],
    [`${root}docs/site/guide/index.html`, 'Run pnpm guide:build first: no guide build'],
    [
      `${root}test-apps/ember/dist-jig/index.html`,
      'Run pnpm stories:build first: no stories build',
    ],
  ]
    .filter(([file]) => !exists(file))
    .map(([, message]) => message)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const missing = missingParts(existsSync, root)
  if (missing.length > 0) throw new Error(missing.join('\n'))
  rmSync(`${root}_site`, { recursive: true, force: true })
  cpSync(`${root}docs/site`, `${root}_site`, { recursive: true })
  cpSync(`${root}packages/dashboard/dist`, `${root}_site/demo`, { recursive: true })
  cpSync(`${root}test-apps/ember/dist-jig`, `${root}_site/stories`, { recursive: true })
  writeFileSync(
    `${root}_site/demo/index.html`,
    demoIndex(readFileSync(`${root}_site/demo/index.html`, 'utf8')),
  )
  console.log('Built _site/ (the site, the guide, the demo and the stories)')
}
