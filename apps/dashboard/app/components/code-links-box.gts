import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { service } from '@ember/service'
import { codeHost } from '@benchdog-ts/core'
import type { CodeHostKind } from '@benchdog-ts/core'

import { commitUrl } from '../code-links.ts'
import type { ReleaseCode } from '../code-links.ts'
import { EDITORS } from '../editor-links.ts'
import type CodeSettingsService from '../services/code-settings.ts'

const eq = (a: unknown, b: unknown) => a === b

interface Signature {
  Element: HTMLElement
  Args: {
    releaseCode: ReleaseCode | null
    release: string
    hosts?: Record<string, CodeHostKind>
  }
}

/**
 * The Code links box (FR-11, FR-15): the repository, the commit and the path maps of the release
 * of an event, and the editor and the folder of the viewer. So a wrong link is easy to correct.
 */
export default class CodeLinksBox extends Component<Signature> {
  @service('code-settings') declare settings: CodeSettingsService

  /** The repository with no scheme: `github.com/alder/shop`. */
  get repository() {
    const host = codeHost(this.args.releaseCode?.repositoryUrl ?? '', this.args.hosts ?? {})
    return host ? host.base.replace(/^https:\/\//, '') : (this.args.releaseCode?.repositoryUrl ?? '')
  }

  get commit() {
    return (this.args.releaseCode?.commit ?? '').slice(0, 7)
  }

  get commitLink() {
    const code = this.args.releaseCode
    return code?.repositoryUrl && code.commit ? commitUrl(code.repositoryUrl, code.commit, this.args.hosts) : null
  }

  pickEditor = (event: Event) => this.settings.setEditor((event.target as HTMLSelectElement).value)
  setRoot = (event: Event) => this.settings.setRoot((event.target as HTMLInputElement).value)

  <template>
    <aside class="bd-card bd-card-padded bd-code-links" aria-label="Code links" data-test-code-links ...attributes>
      <h2>Code links</h2>
      {{#if @releaseCode}}
        <dl class="bd-kv">
          {{#if this.repository}}<div data-test-code-fact><dt>Repository</dt> <dd>{{this.repository}}</dd></div>{{/if}}
          {{#if this.commit}}
            <div data-test-code-fact><dt>Commit</dt> <dd>{{#if this.commitLink}}<a href={{this.commitLink}} target="_blank" rel="noopener noreferrer">{{this.commit}}</a>{{else}}{{this.commit}}{{/if}}</dd></div>
          {{/if}}
          {{#each @releaseCode.pathMaps as |m|}}
            <div data-test-code-fact><dt>Path map</dt> <dd>{{m.from}} → {{m.to}}</dd></div>
          {{/each}}
        </dl>
        <p class="bd-muted">The repository and the commit come from the release {{@release}}. The editor and its folder are your choice in this browser.</p>
      {{else}}
        <p class="bd-muted" data-test-code-hint>Release {{if @release @release "(none)"}} has no repository. Set it with benchdog releases set, or on the Releases page, to link to GitHub.</p>
      {{/if}}
      <label class="bd-code-setting">
        <span>Editor</span>
        <select class="bd-select" {{on "change" this.pickEditor}}>
          {{#each EDITORS as |e|}}
            <option value={{e.id}} selected={{if (eq e.id this.settings.editor) true}}>{{e.name}}</option>
          {{/each}}
        </select>
      </label>
      <label class="bd-code-setting">
        <span>Editor folder</span>
        <input class="bd-input" type="text" placeholder="/Users/you/alder/shop" value={{this.settings.root}} {{on "input" this.setRoot}} />
      </label>
    </aside>
  </template>
}
