import type { TOC } from '@ember/component/template-only'
import { hash } from '@ember/helper'
import { LinkTo } from '@ember/routing'
import type { CodeHostKind, CodeLine } from '@benchdog-ts/core'

import CodeLink from './code-link.gts'
import type { StoredReleaseCode } from '../code-links.ts'

const eq = (a: unknown, b: unknown) => a === b
const plus = (a: number, b: number) => a + b

interface Signature {
  Args: {
    file: string
    line: CodeLine
    releaseCode: StoredReleaseCode | null
    hosts: Record<string, CodeHostKind>
  }
}

/**
 * The detail of a line of the Code page (FR-18): its code link, its issues, its newest trace and
 * replay, and the context lines of its newest error. Benchdog does not read the repository (DEC-4).
 */
const CodeLineDetail: TOC<Signature> = <template>
  <aside class="bd-card bd-card-padded bd-log-detail" aria-label="Line {{@line.line}}" data-test-line-detail>
    <h2 class="bd-mono">Line {{@line.line}} <span class="bd-muted">{{@line.function}}</span></h2>
    <p><CodeLink @file={{@file}} @line={{@line.line}} @release={{@releaseCode}} @hosts={{@hosts}} /></p>
    <p class="bd-span-links" data-test-line-links>
      {{#each @line.issues as |fp|}}
        <LinkTo @route="issue" @model={{fp}}>Issue</LinkTo>
      {{/each}}
      {{#if @line.newestTraceId}}
        <LinkTo @route="trace" @model={{@line.newestTraceId}} @query={{hash span=null view=null from=null to=null}}>Newest trace</LinkTo>
      {{/if}}
      {{#if @line.newestReplayId}}
        <LinkTo @route="replay" @model={{@line.newestReplayId}} @query={{hash t=null tab=null row=null at=null}}>Newest replay</LinkTo>
      {{/if}}
    </p>
    {{#if @line.context}}
      <div class="bd-code" role="group" tabindex="0" aria-label="Code of the newest error of line {{@line.line}}">
        {{#each @line.context.lines as |text i|}}
          <div data-test-context-line data-line={{plus @line.context.start i}} data-hit={{if (eq (plus @line.context.start i) @line.context.hit) "true"}}><span>{{plus @line.context.start i}}</span><span>{{text}}</span></div>
        {{/each}}
      </div>
      <p class="bd-muted">The code comes from the context lines of the newest error. Benchdog does not read the repository.</p>
    {{/if}}
  </aside>
</template>

export default CodeLineDetail
