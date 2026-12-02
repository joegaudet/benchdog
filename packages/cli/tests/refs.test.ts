import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { findReferences } from '../src/index.js'

const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'benchdog-refs-'))
  mkdirSync(join(dir, 'app'))
  mkdirSync(join(dir, 'node_modules', 'x'), { recursive: true })
  writeFileSync(join(dir, 'app', 'checkout.ts'), "if (flags.enabled('new-checkout', actor)) {}\n")
  writeFileSync(
    join(dir, 'app', 'page.gts'),
    '<template>{{#if (enabled "new-checkout")}}{{/if}}</template>\n',
  )
  writeFileSync(
    join(dir, 'app', 'billing.rb'),
    'Benchdog.enabled?(:dark_mode) || Benchdog.enabled?("dark-mode")\n',
  )
  writeFileSync(join(dir, 'app', 'notes.md'), 'old-search is gone\n')
  writeFileSync(join(dir, 'node_modules', 'x', 'index.js'), "enabled('old-search')\n")
  writeFileSync(
    join(dir, 'flags.json'),
    JSON.stringify({ flags: { 'new-checkout': {}, 'dark-mode': {}, 'old-search': {} } }),
  )
  return dir
}

describe('findReferences', () => {
  it('finds each quoted key in source files, and skips node_modules and other files', async () => {
    const dir = project()
    const refs = await findReferences(dir, ['new-checkout', 'dark-mode', 'old-search'])
    expect(refs['new-checkout']!.map(r => [r.file, r.line])).toEqual([
      ['app/checkout.ts', 1],
      ['app/page.gts', 1],
    ])
    expect(refs['dark-mode']!.map(r => r.file)).toEqual(['app/billing.rb'])
    expect(refs['old-search']).toEqual([])
  })

  it('does not match a key inside a longer key', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'benchdog-refs-'))
    writeFileSync(join(dir, 'a.ts'), "enabled('new-checkout-v2')\n")
    expect((await findReferences(dir, ['new-checkout']))['new-checkout']).toEqual([])
  })

  it('searches only the given paths, and keeps each file relative to the root', async () => {
    const dir = project()
    mkdirSync(join(dir, 'lib'))
    writeFileSync(join(dir, 'lib', 'flags.ts'), "enabled('dark-mode')\n")
    writeFileSync(join(dir, 'other.ts'), "enabled('dark-mode')\n")
    const refs = await findReferences(dir, ['dark-mode'], ['lib', 'app', 'app/'])
    expect(refs['dark-mode']!.map(r => r.file)).toEqual(['app/billing.rb', 'lib/flags.ts'])
  })
})

describe('benchdog refs (the command)', () => {
  const bin = fileURLToPath(new URL('../dist/bin.js', import.meta.url))
  const run = (args: string[]) => {
    try {
      return { code: 0, out: execFileSync('node', [bin, ...args], { encoding: 'utf8' }) }
    } catch (e) {
      const err = e as { status: number; stdout: string }
      return { code: err.status, out: err.stdout }
    }
  }

  it('lists the flags that no code uses, and fails with --check', () => {
    const dir = project()
    const report = run(['refs', '--flags', join(dir, 'flags.json'), '--dir', dir])
    expect(report.code).toBe(0)
    expect(report.out).toContain('new-checkout  2 references')
    expect(report.out).toContain('old-search  not used in code')

    const check = run(['refs', '--flags', join(dir, 'flags.json'), '--dir', dir, '--check'])
    expect(check.code).toBe(1)
  })

  it('prints JSON with the absolute root, and limits the search with --path', () => {
    const dir = project()
    writeFileSync(join(dir, 'other.ts'), "enabled('new-checkout')\n")
    const report = run([
      'refs',
      '--flags',
      join(dir, 'flags.json'),
      '--dir',
      dir,
      '--json',
      '--path',
      'app',
    ])
    expect(report.code).toBe(0)
    const json = JSON.parse(report.out)
    expect(json.root).toBe(dir)
    expect(Number.isNaN(Date.parse(json.generatedAt))).toBe(false)
    expect(json.references['new-checkout']).toEqual([
      { file: 'app/checkout.ts', line: 1, text: "if (flags.enabled('new-checkout', actor)) {}" },
      {
        file: 'app/page.gts',
        line: 1,
        text: '<template>{{#if (enabled "new-checkout")}}{{/if}}</template>',
      },
    ])
    expect(json.references['old-search']).toEqual([])

    const absolute = run(
      ['refs', '--flags', join(dir, 'flags.json'), '--dir', dir, '--json'].concat([
        '--path',
        join(dir, 'app'),
      ]),
    )
    expect(absolute.code).toBe(0)
    expect(JSON.parse(absolute.out).references).toEqual(json.references)
  })

  it('refuses a --path outside the root, or one that does not exist', () => {
    const dir = project()
    const flags = join(dir, 'flags.json')
    expect(run(['refs', '--flags', flags, '--dir', dir, '--path', '..']).code).toBe(2)
    expect(run(['refs', '--flags', flags, '--dir', dir, '--path', 'nope']).code).toBe(2)
  })
})
