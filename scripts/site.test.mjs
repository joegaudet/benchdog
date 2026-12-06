// Checks the static landing page in docs/site (the parts that Pages and link previews need, and
// the brand colours from the plan, docs/prd/2026-12-01-benchdog-plan/index.html, Phase 0), the guide's docs-app sources and the site build.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { highlightPage } from './site-highlight.mjs'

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

test('the landing page says that Benchdog is released on npm, RubyGems and PyPI', () => {
  const html = read('index.html')
  assert.doesNotMatch(html, /not released yet|Planned/)
  const status = html.match(/class="status"[^>]*>([\s\S]*?)<\/span/)?.[1] ?? ''
  assert.match(status, /npmjs\.com\/package\/@benchdog-ts\/core/)
  assert.match(status, /rubygems\.org\/gems\/benchdog-rails/)
  assert.match(status, /pypi\.org\/project\/benchdog-django/)
})

test('the landing page embeds the live demo and links the guide', () => {
  const html = read('index.html')
  assert.match(html, /<iframe[^>]+src="demo\/"[^>]+title="[^"]+"/)
  assert.match(html, /href="guide\/"/)
  for (const stack of ['Express', 'Prisma', 'Ember', 'Rails', 'Django'])
    assert.match(html, new RegExp(stack))
})

test('the landing page links the Jig stories', () => {
  const html = read('index.html')
  assert.match(html, /<li><a href="stories\/">Stories<\/a><\/li>/)
  assert.match(html, /<a href="stories\/">Stories<\/a>/)
})

test('the stories build from the Ember test app, as in the siblings', () => {
  const root = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(root.scripts['stories:build'], 'pnpm --filter test-app run build:jig')
  const app = JSON.parse(
    readFileSync(new URL('../test-apps/ember/package.json', import.meta.url), 'utf8'),
  )
  assert.equal(app.scripts['build:jig'], 'JIG_BUILD=1 vite build')
  const pages = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8')
  assert.match(pages, /- run: pnpm stories:build\n\s+- run: pnpm site:build/)
})

test('the landing page has an Authz section that links the Authz guide', () => {
  const html = readFileSync(new URL('index.html', site), 'utf8')
  assert.match(html, /<h2 id="authz-title">Authz/)
  assert.match(html, /href="guide\/authz\/concepts\.md"/)
  for (const engine of ['Casbin', 'OPA', 'Cerbos', 'OpenFGA'])
    assert.match(html, new RegExp(engine))
})

test('the landing page has the sibling nav and the Ember Workbench footer', () => {
  const html = read('index.html')
  assert.match(html, /<nav class="site-nav"[^>]*>/)
  assert.match(html, /<li class="brand">/)
  assert.match(html, /<footer class="wb-footer">/)
  assert.match(html, /Part of Ember Workbench/)
  assert.match(html, /<link rel="stylesheet" href="workbench-footer\.css"/)
  assert.match(html, /href="https:\/\/joegaudet\.com\/benchdog\/" aria-current="page">/)
  for (const sibling of [
    'harnessed',
    'real-enums',
    'ember-formwright',
    'ember-joinery',
    'switchyard',
  ])
    assert.match(html, new RegExp(`href="https://joegaudet\\.com/${sibling}/"`))
})

// The guide is the docs-app (Kolay), as in the sibling projects. Its build writes
// docs/site/guide/, which is not in git, so these tests read the sources.
const docsApp = new URL('../docs-app/', import.meta.url)
const readApp = file => readFileSync(new URL(file, docsApp), 'utf8')

test('the guide is a docs-app with a page for each topic, in sections', () => {
  const order = JSON.parse(readApp('app/templates/meta.json')).order
  assert.deepEqual(order, [
    'getting-started',
    'concepts',
    'servers',
    'front-ends',
    'authz',
    'operations',
    'observe',
    'more',
  ])
  const pages = {
    'getting-started': ['introduction', 'installation'],
    concepts: ['flags', 'evaluation'],
    servers: [
      'express',
      'hono',
      'fastify',
      'next',
      'remix',
      'nestjs',
      'rails',
      'django',
      'prisma',
      'redis',
    ],
    'front-ends': ['ember', 'browser-client', 'react', 'vue', 'svelte', 'openfeature'],
    authz: [
      'concepts',
      'node',
      'rails',
      'python',
      'front-ends',
      'ember-router',
      'engines',
      'identity',
      'stores',
      'admin',
      'testing',
      'vectors',
    ],
    operations: ['dashboard', 'audience', 'segments', 'audit-log', 'lifecycle', 'testing'],
    observe: [
      'overview',
      'self-host',
      'events',
      'privacy',
      'experiments',
      'rum',
      'backends',
      'errors',
      'traces-and-logs',
      'code-links',
      'replay',
      'alerts',
      'testing',
    ],
    more: ['from-flipper'],
  }
  for (const [section, names] of Object.entries(pages)) {
    assert.deepEqual(JSON.parse(readApp(`app/templates/${section}/meta.json`)).order, names)
    for (const name of names) {
      const md = readApp(`app/templates/${section}/${name}.md`)
      assert.match(md, /^# \S/, `${section}/${name}.md has no title`)
    }
  }
})

test('the guide builds into docs/site/guide with a 404 fallback, as the siblings do', () => {
  const pkg = JSON.parse(readApp('package.json'))
  assert.equal(
    pkg.scripts.build,
    'BENCHDOG_GUIDE=1 vite build --outDir ../docs/site/guide --emptyOutDir && cp ../docs/site/guide/index.html ../docs/site/404.html',
  )
  const root = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(root.scripts['guide:build'], 'pnpm --filter docs-app run build')
  assert.match(root.scripts.typecheck, /--filter docs-app/)
  const ignored = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8')
  assert.match(ignored, /^docs\/site\/guide\/$/m)
  assert.match(ignored, /^docs\/site\/404\.html$/m)
})

test('the guide has a live evaluator on the real core', () => {
  assert.match(readApp('app/templates/concepts/evaluation.md'), /<LiveEvaluator \/>/)
  assert.match(readApp('app/components/live-evaluator.gts'), /from '@benchdog-ts\/core'/)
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

test('scripts/build-site.mjs needs the built guide and stories', async () => {
  const { missingParts } = await import('./build-site.mjs')
  assert.deepEqual(
    missingParts(() => true),
    [],
  )
  assert.deepEqual(
    missingParts(() => false),
    [
      'Run pnpm build first: no dashboard build',
      'Run pnpm guide:build first: no guide build',
      'Run pnpm stories:build first: no stories build',
    ],
  )
})

test('the hero is the dark band of the siblings, with a picture of a rollout', () => {
  const html = read('index.html')
  const css = read('site.css')
  assert.match(html, /<header class="hero-band">/)
  assert.match(html, /<h1>[^<]*<span class="gradient-text">[^<]+<\/span>\.<\/h1>/)
  assert.match(html, /<figure\s+class="hero-art"/)
  assert.match(html, /class="install"/)
  // The band is dark in both themes and has the faint grid of the siblings.
  assert.match(css, /\.hero-band\s*\{[^}]*background-color:\s*#0b0b14/)
  assert.match(css, /\.hero-band::before\s*\{[^}]*background-size:\s*48px 48px/)
})

test('the landing page shows Observe as a key feature, above the demo', () => {
  const html = read('index.html')
  const hero = html.slice(html.indexOf('<header class="hero-band">'), html.indexOf('</header>'))
  assert.match(hero, /experiments/i)
  assert.match(hero, /traces/i)
  assert.match(html, /<li><a href="#observe-title">Observe<\/a><\/li>/)
  const observe = html.indexOf('id="observe-title"')
  assert.ok(
    observe > 0 && observe < html.indexOf('id="demo-title"'),
    'Observe comes before the demo',
  )
  // The trace picture: one click, through the backend, into a job.
  assert.match(html, /<figure\s+class="trace"/)
  for (const span of ['click', 'POST /orders', 'OrdersController#create', 'ReceiptJob'])
    assert.ok(html.includes(span), `the trace shows ${span}`)
  for (const feature of [
    'Typed events',
    'Experiments',
    'Consent',
    'Errors',
    'Session replay',
    'Logs',
    'Alerts',
    'AI spans',
  ])
    assert.match(html, new RegExp(`<h3>${feature}`), `a card for ${feature}`)
})

test('the comparison tables are matrices with marks, and Benchdog is the first column', () => {
  const html = read('index.html')
  const tables = html.match(/<table class="matrix">[\s\S]*?<\/table>/g) ?? []
  assert.equal(tables.length, 2)
  for (const table of tables) {
    assert.match(table, /<th scope="col" class="us">Benchdog<\/th>/)
    // Each yes, no and partly cell is a mark that a screen reader reads as a word.
    assert.doesNotMatch(table, /<td>(Yes|No|Partly)<\/td>/)
    assert.match(table, /<td class="yes"><span>Yes<\/span><\/td>/)
  }
})

test('the landing page copy avoids the slogan patterns', () => {
  const text = read('index.html').replace(/<[^>]+>/g, ' ')
  assert.doesNotMatch(text, /Audit you can trust|Same answer everywhere|Every change/)
})

test('pages.yml writes the skillsaw knowledge base as one bundle to docs/ of the site', async () => {
  const pages = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8')
  const bundle = pages.indexOf(
    'npx -y @skillsaw/cli@0.5 publish tree --assets files --out _site/docs',
  )
  assert.ok(
    bundle > pages.indexOf('pnpm site:build'),
    'site:build empties _site/, so the bundle comes after it',
  )
  assert.ok(bundle < pages.indexOf('upload-pages-artifact'), 'the upload has the bundle')
  assert.ok(existsSync(new URL('../docs/tree.json', import.meta.url)), 'docs/tree.json is missing')
  const build = await import('./build-site.mjs')
  assert.equal(
    build.KNOWLEDGE_BASE,
    undefined,
    'build-site.mjs does not copy the pages: the bundle has them',
  )
})

/** The text of an HTML fragment: no tags, and the entities that the page uses decoded. */
const textOf = fragment =>
  fragment
    .replace(/<[^>]+>/g, '')
    .replace(/&#x3C;|&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x26;|&amp;/g, '&')
/** The code blocks of the page: each `<pre>` with its attributes and the body of its `<code>`. */
const codeBlocks = html =>
  [...html.matchAll(/<pre(\s[^>]*)?><code[^>]*>([\s\S]*?)<\/code><\/pre>/g)].map(
    ([, attrs = '', body]) => ({ attrs, body }),
  )
const COLOUR = /color:light-dark\((#[0-9a-fA-F]{6}), (#[0-9a-fA-F]{6})\)/g

test('the landing page highlights each code block with Shiki, for light and dark', () => {
  const blocks = codeBlocks(read('index.html'))
  assert.equal(blocks.length, 5)
  for (const { attrs, body } of blocks) {
    assert.match(attrs, /^\s+data-lang="[\w-]+"\s*$/, 'each code block names its language')
    assert.match(body, /<span style="color:light-dark\(#/, textOf(body).slice(0, 40))
  }
})

test('the landing page is the page that `pnpm site:highlight` writes', async () => {
  const html = read('index.html')
  assert.equal(await highlightPage(html), html, 'run pnpm site:highlight')
})

test('scripts/site-highlight.mjs highlights a block from its text, and a second run changes nothing', async () => {
  const plain = '<pre data-lang="bash"><code>pnpm add a &amp;&amp; echo &lt;b&gt;</code></pre>'
  const once = await highlightPage(plain)
  assert.match(
    once,
    /^<pre data-lang="bash"><code><span class="line"><span style="color:light-dark/,
  )
  assert.equal(textOf(once), 'pnpm add a && echo <b>')
  assert.equal(await highlightPage(once), once)
  // Prettier can put the attribute of a long first line on a line of its own.
  const wrapped = once.replace('<pre data-lang="bash">', '<pre\n  data-lang="bash"\n>')
  assert.equal(await highlightPage(wrapped), wrapped)
  assert.equal(
    await highlightPage('<pre><code>plain</code></pre>'),
    '<pre><code>plain</code></pre>',
  )
})

test('each colour of the code meets WCAG AA on the code background of Pico, light and dark', () => {
  const html = read('index.html')
  // --pico-code-background-color of Pico 2.0.6, which the page loads, in light and in dark.
  assert.match(html, /cdn\.jsdelivr\.net\/npm\/@picocss\/pico@2\.0\.6\/css\/pico\.min\.css/)
  const background = { light: '#f3f5f7', dark: '#1a1f28' }
  const luminance = hex =>
    [1, 3, 5]
      .map(at => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index], 0)
  const contrast = (a, b) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (high + 0.05) / (low + 0.05)
  }
  const colours = [...html.matchAll(COLOUR)]
  assert.ok(colours.length > 0)
  for (const [, light, dark] of colours) {
    assert.ok(contrast(light, background.light) >= 4.5, `${light} on ${background.light}`)
    assert.ok(contrast(dark, background.dark) >= 4.5, `${dark} on ${background.dark}`)
  }
})
