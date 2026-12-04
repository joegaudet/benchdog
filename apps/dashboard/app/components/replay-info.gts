import Component from '@glimmer/component'
import { userAgentInfo } from '@benchdog-ts/core'
import type { ReplayMeta } from '@benchdog-ts/core'

import type { ReplayClock } from '../replay-clock.ts'

/**
 * The Info tab (FR-11): the person, the session and its page loads, the browser and the OS (from
 * the user agent at record time), the viewport, the consent, the release, and the flags and
 * variants that the page checked with their experiments.
 */
export default class ReplayInfo extends Component<{
  Args: { clock: ReplayClock; meta: ReplayMeta | null }
}> {
  get index() {
    return this.args.clock.index
  }

  get person() {
    const m = this.args.meta
    if (!m) return 'Not known'
    if (m.userId && m.anonymousId) return `${m.userId} (${m.anonymousId} before login)`
    return m.userId || m.anonymousId || 'Anonymous'
  }

  get session() {
    const m = this.args.meta
    if (!m?.sessionId) return 'Not known'
    const n = m.pageLoads.length
    return `${m.sessionId} · ${n} page load${n === 1 ? '' : 's'}`
  }

  get browser() {
    const ua = this.index.meta?.userAgent || this.args.meta?.userAgent || ''
    if (!ua) return 'Not known'
    const i = userAgentInfo(ua, this.index.meta?.platformVersion ?? '')
    const browser = [i.browser, i.browserVersion].filter(Boolean).join(' ')
    const os = [i.os, i.osVersion].filter(Boolean).join(' ')
    return [browser, os].filter(Boolean).join(' on ') || ua
  }

  get viewport() {
    const v = this.index.viewport
    return v ? `${v.width} × ${v.height}` : 'Not known'
  }

  get release() {
    return this.index.meta?.release || this.args.meta?.release || 'Not known'
  }

  get flags() {
    return this.index.flags.map(f => ({
      key: f.key,
      text: `${String(f.variation ?? f.value)}${f.experiment ? ` (experiment ${f.experiment})` : ''}`,
    }))
  }

  <template>
    <h2 class="bd-inspector-head">Person and device</h2>
    <dl class="bd-kv" data-test-info>
      <dt>Person</dt><dd>{{this.person}}</dd>
      <dt>Session</dt><dd>{{this.session}}</dd>
      <dt>Browser</dt><dd>{{this.browser}}</dd>
      <dt>Viewport</dt><dd>{{this.viewport}}</dd>
      <dt>Consent</dt><dd>Replay (the page records only with replay consent)</dd>
      <dt>Release</dt><dd>{{this.release}}</dd>
    </dl>
    <h2 class="bd-inspector-head">Flags and experiments</h2>
    {{#if this.flags.length}}
      <dl class="bd-kv" data-test-flags>
        {{#each this.flags as |f|}}
          <dt class="bd-mono">{{f.key}}</dt><dd>{{f.text}}</dd>
        {{/each}}
      </dl>
    {{else}}
      <p class="bd-inspector-note">The page checked no flag while it recorded.</p>
    {{/if}}
  </template>
}
