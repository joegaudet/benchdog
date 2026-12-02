// Checks the static landing page in docs/site: the parts that Pages and link previews need, and
// the brand colours from BENCHDOG_PLAN.md (Phase 0).
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const site = new URL('../docs/site/', import.meta.url)
const read = file => readFileSync(new URL(file, site), 'utf8')

test('index.html has a title, a description and the canonical URL', () => {
  const html = read('index.html')
  assert.match(html, /<title>Benchdog<\/title>/)
  assert.match(html, /<meta\s+name="description"\s+content="[^"]+"/)
  assert.match(html, /<link rel="canonical" href="https:\/\/joegaudet\.com\/benchdog\/" \/>/)
})

test('index.html links the favicon and shows the logo', () => {
  const html = read('index.html')
  assert.match(html, /<link rel="icon" href="logo\.svg" type="image\/svg\+xml" \/>/)
  assert.match(html, /src="logo\.svg"/)
  for (const file of ['logo.svg', 'site.css']) {
    assert.ok(existsSync(new URL(file, site)), `${file} is missing`)
  }
})

test('site.css has the green accent for light and dark themes', () => {
  const css = read('site.css')
  assert.match(css, /--brand-green:\s*#15803d;/)
  assert.match(css, /--brand-amber:\s*#f59e0b;/)
  assert.match(css, /--brand-green-light:\s*#4ade80;/)
  assert.match(
    css,
    /prefers-color-scheme: dark[\s\S]*--pico-primary:\s*var\(--brand-green-light\);/,
  )
})

test('the logo is two dogs that hold a board on a bench top', () => {
  const svg = read('logo.svg')
  assert.match(svg, /<title id="t">Benchdog<\/title>/)
  // The two dogs are the only parts in the accent paint.
  assert.equal(svg.match(/<rect[^>]+fill="url\(#o\)"/g)?.length, 2)
})

test('the landing page says that Benchdog is released on npm', () => {
  const html = read('index.html')
  assert.doesNotMatch(html, /On the bench: not released yet/)
  assert.match(html, /class="status"[^>]*>[\s\S]*?npmjs\.com\/package\/@benchdog-ts\/core/)
  // The Ruby and Python packages are not on their registries, and the page says so.
  assert.match(html, /Ruby and Python cores<\/td>\s*<td>Written, not released yet/)
})

test('the landing page embeds the live demo and links the guide', () => {
  const html = read('index.html')
  assert.match(html, /<iframe[^>]+src="demo\/"[^>]+title="[^"]+"/)
  assert.match(html, /href="guide\/"/)
  for (const stack of ['Express', 'Prisma', 'Ember', 'Rails', 'Django'])
    assert.match(html, new RegExp(stack))
})

test('the guide covers each part of the TypeScript slice', () => {
  const html = read('guide/index.html')
  assert.match(html, /<title>Benchdog guide<\/title>/)
  for (const id of [
    'install',
    'flags',
    'evaluation',
    'express',
    'prisma',
    'redis',
    'ember',
    'browser',
    'dashboard',
    'audit',
    'testing',
    'flipper',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `the guide has no section #${id}`)
  }
})

test('scripts/build-site.mjs puts the dashboard in demo mode', async () => {
  const { demoIndex } = await import('./build-site.mjs')
  const out = demoIndex('<head><meta name="benchdog-api" content="" /></head>')
  assert.match(out, /<meta name="benchdog-api" content="demo:memory" \/>/)
  assert.throws(() => demoIndex('<head></head>'), /benchdog-api/)
})

test('demoIndex also reads the minified tag that Vite writes', async () => {
  const { demoIndex } = await import('./build-site.mjs')
  assert.match(demoIndex('<meta name="benchdog-api" content="">'), /content="demo:memory"/)
})
