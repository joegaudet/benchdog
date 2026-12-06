// Phase 31d, L-2: each Benchdog grid uses the template form of Lattice 1.1 (Lattice ADR 0028):
// `<DataGrid … as |g|>` with `<g.Column>` declarations and cell blocks. The engine form
// (`constructTable` and column objects) stays only where the columns are generated.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dirs = ['apps/dashboard/app', 'apps/dashboard/tests', 'docs-app/app']

/** The files that make generated columns, and so keep the engine form. None today. */
const GENERATED = new Set([])

function* sources(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* sources(path)
    else if (/\.(gts|ts)$/.test(name)) yield path
  }
}

const files = dirs
  .flatMap(dir => [...sources(join(root, dir))])
  .map(path => ({
    file: relative(root, path),
    text: readFileSync(path, 'utf8'),
  }))

test('no grid outside the generated columns calls constructTable', () => {
  const found = files.filter(f => !GENERATED.has(f.file) && /\bconstructTable\s*\(/.test(f.text))
  assert.deepEqual(
    found.map(f => f.file),
    [],
  )
})

test('no grid uses DataColumn objects', () => {
  const found = files.filter(f => /\bDataColumn\b/.test(f.text))
  assert.deepEqual(
    found.map(f => f.file),
    [],
  )
})

test('each DataGrid declares its columns in its template', () => {
  const found = files.filter(f => /<DataGrid\b[^>]*@columns=/s.test(f.text))
  assert.deepEqual(
    found.map(f => f.file),
    [],
  )
  const grids = files.filter(f => f.file.endsWith('.gts') && /<DataGrid\b/.test(f.text))
  assert.ok(grids.length > 10, `only ${grids.length} files have a DataGrid`)
  for (const f of grids) assert.match(f.text, /<DataGrid\b[^>]*\bas \|g\|\s*>/s, f.file)
})
