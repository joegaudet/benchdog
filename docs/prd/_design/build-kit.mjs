// Builds dashboard-used.css: the CSS rules that the pages of the built demo dashboard use.
// Usage: node build-kit.mjs <out dir> <demo base URL> [playwright module path]
// Example: node docs/prd/_design/build-kit.mjs docs/prd/_design http://localhost:4590/benchdog/demo/
import { writeFileSync } from 'node:fs'
const [out, base, pw = 'playwright'] = process.argv.slice(2)
if (!out || !base) throw new Error('Usage: node build-kit.mjs <out dir> <demo base URL> [playwright module path]')
const { chromium } = await import(pw)
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
await p.goto(base + '#/replays'); await p.waitForTimeout(2500)
await p.evaluate(() => { window.__used = new Set() })
const mark = () => p.evaluate(() => {
  const walk = (rules, path) => { for (const [i, r] of [...rules].entries()) {
    const key = path + '/' + i
    if (r.selectorText) {
      const sels = r.selectorText.split(',')
      for (const s of sels) { const t = s.replace(/::?(before|after|placeholder|marker|selection|backdrop|file-selector-button|-webkit-[a-z-]+|-moz-[a-z-]+)/g,'').replace(/:(hover|focus|focus-visible|focus-within|active|visited|disabled|checked|invalid|enabled|first-child|last-child|not\(\))/g,'') ; let hit=false; try { hit = !t.trim() || !!document.querySelector(t) } catch { hit = /:root|html|body|\*/.test(t) } if (hit || /:root|^\s*\.dark|^\s*html|^\s*\*|^\s*body/.test(s)) { window.__used.add(key); break } }
    } else if (r.cssRules) walk(r.cssRules, key)
    else window.__used.add(key) } }
  ;[...document.styleSheets].forEach((s, i) => walk(s.cssRules, 's' + i))
})
const pages = ['#/replays','#/replays/replay-checkout','#/issues','#/traces','#/logs','#/new','#/settings/privacy','#/experiments','#/alerts','#/events','#/audit','#/segments','#/approvals','#/settings/consent']
for (const r of pages) { await p.evaluate(h => (location.hash = h), r); await p.waitForTimeout(1300); await mark() }
for (const [list, sel] of [['#/issues','a[href*="#/issues/"]'],['#/traces','a[href*="#/traces/"]'],['#/','a[href*="#/flags/"]']]) {
  await p.evaluate(h => (location.hash = h), list); await p.waitForTimeout(1300)
  const a = await p.$(sel); if (a) { await a.click(); await p.waitForTimeout(1500); await mark() }
}
const css = await p.evaluate(() => {
  const emit = (rules, path) => [...rules].map((r, i) => { const key = path + '/' + i
    if (r.selectorText) return window.__used.has(key) ? r.cssText : ''
    if (r.cssRules && !(r instanceof CSSKeyframesRule)) { const inner = emit(r.cssRules, key); if (!inner.trim()) return ''; const head = r.cssText.slice(0, r.cssText.indexOf('{')); return head + '{\n' + inner + '\n}' }
    return r.cssText }).filter(Boolean).join('\n')
  return [...document.styleSheets].map((s, i) => emit(s.cssRules, 's' + i)).join('\n')
})
writeFileSync(out + '/dashboard-used.css', '/* Generated from the built Benchdog demo dashboard: only the CSS rules that its pages use (Joinery, Tailwind and app.css). Do not edit. Build it again with the PRD kit script. */\n' + css)
await b.close()
