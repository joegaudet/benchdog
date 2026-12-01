// Puts the website together in _site/: docs/site, plus the built dashboard in demo mode at
// _site/demo/. In demo mode the dashboard runs the real admin API on a store in memory in the
// browser. Run `pnpm build` first.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const META = /<meta name="benchdog-api" content="[^"]*"\s*\/?>/

/** The dashboard's index.html, with the API set to the in-browser demo. */
export function demoIndex(html) {
  if (!META.test(html)) throw new Error('index.html has no benchdog-api meta tag')
  return html.replace(META, '<meta name="benchdog-api" content="demo:memory" />')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const dashboard = `${root}packages/dashboard/dist`
  if (!existsSync(`${dashboard}/index.html`))
    throw new Error('Run pnpm build first: no dashboard build')
  rmSync(`${root}_site`, { recursive: true, force: true })
  cpSync(`${root}docs/site`, `${root}_site`, { recursive: true })
  cpSync(dashboard, `${root}_site/demo`, { recursive: true })
  writeFileSync(
    `${root}_site/demo/index.html`,
    demoIndex(readFileSync(`${root}_site/demo/index.html`, 'utf8')),
  )
  console.log('Built _site/ (the site, the guide and the demo)')
}
