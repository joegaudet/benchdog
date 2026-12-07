import Component from '@glimmer/component'
import { service } from '@ember/service'
import type { CodeHostKind } from '@benchdog-ts/core'

import { codeLink } from '../code-links.ts'
import type { ReleaseCode } from '../code-links.ts'
import type CodeSettingsService from '../services/code-settings.ts'

interface Signature {
  Element: HTMLSpanElement
  Args: {
    file: string
    line?: number
    release: ReleaseCode | null
    releaseName?: string
    hosts?: Record<string, CodeHostKind>
  }
}

/**
 * A file and a line as a link to the repository host at the commit of the release, with an icon
 * that opens the file in the editor of the viewer (FR-15). With no repository, the path shows as
 * text. The browser builds the link: Benchdog never calls the host (NFR-4).
 */
export default class CodeLink extends Component<Signature> {
  @service('code-settings') declare settings: CodeSettingsService

  get link() {
    return codeLink({
      file: this.args.file,
      ...(this.args.line ? { line: this.args.line } : {}),
      release: this.args.release,
      ...(this.args.releaseName ? { releaseName: this.args.releaseName } : {}),
      ...(this.args.hosts ? { hosts: this.args.hosts } : {}),
      editor: this.settings.choice,
    })
  }

  get text() {
    const l = this.link
    return l.line ? `${l.path}:${l.line}` : l.path
  }

  <template>
    <span class="bd-cl" ...attributes>
      {{#if this.link.host}}
        <a href={{this.link.host.url}} target="_blank" rel="noopener noreferrer" aria-label="{{this.text}}, at the commit on {{this.link.host.name}}" data-test-host-link>
          <svg class="bd-cl-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5" /></svg>
          <span class="bd-cl-file" data-test-code-path>{{this.text}}</span>
        </a>
      {{else}}
        <span class="bd-cl-file bd-mono" data-test-code-path title={{this.link.hint}}>{{this.text}}</span>
      {{/if}}
      {{#if this.link.editor}}
        <a href={{this.link.editor.url}} class="bd-cl-ed" aria-label="Open {{this.text}} in {{this.link.editor.name}}" title="Open in {{this.link.editor.name}}" data-test-editor-link>
          <svg class="bd-cl-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
        </a>
      {{/if}}
    </span>
  </template>
}
