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
  assert.match(html, /<link rel="icon" href="favicon\.svg" type="image\/svg\+xml" \/>/)
  assert.match(html, /src="logo\.svg"/)
  for (const file of ['favicon.svg', 'logo.svg', 'site.css']) {
    assert.ok(existsSync(new URL(file, site)), `${file} is missing`)
  }
})

test('site.css has the green accent for light and dark themes', () => {
  const css = read('site.css')
  assert.match(css, /--brand-green:\s*#15803d;/)
  assert.match(css, /--brand-amber:\s*#f59e0b;/)
  assert.match(css, /prefers-color-scheme: dark[\s\S]*--pico-primary:\s*#4ade80;/)
  assert.match(css, /\[data-theme='dark'\][\s\S]*--pico-primary:\s*#4ade80;/)
})

test('the logo is a raised peg in a bench top', () => {
  const svg = read('logo.svg')
  assert.match(svg, /<title id="t">Benchdog<\/title>/)
  assert.match(svg, /class="peg"/)
  assert.match(svg, /class="bench"/)
})
