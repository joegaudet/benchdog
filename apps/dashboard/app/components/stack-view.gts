import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import type { CodeFrame, CodeHostKind } from '@benchdog-ts/core'

import CodeLink from './code-link.gts'
import Segmented from './segmented.gts'
import { libraryName } from '../code-links.ts'
import type { ReleaseCode } from '../code-links.ts'

/** A backend exception of the same trace (FR-16). */
export interface StackCause {
  service: string
  release: string
  releaseCode: ReleaseCode | null
  type: string
  message: string
  frames: CodeFrame[]
}

/** One row of a stack: a frame, or a run of library frames. */
interface StackRow {
  frame?: CodeFrame
  /** The index of the frame in the stack, for the open context lines. */
  index: number
  /** A run of library frames: the count and the libraries. */
  library?: { count: number; names: string }
}

const MODES = [
  { value: 'app', label: 'In app' },
  { value: 'all', label: 'All frames' },
  { value: 'raw', label: 'Raw' },
]

const eq = (a: unknown, b: unknown) => a === b

/** The rows of the frames: in "In app", library frames between app frames are one row. */
function stackRows(frames: readonly CodeFrame[], all: boolean): StackRow[] {
  if (all) return frames.map((frame, index) => ({ frame, index }))
  const rows: StackRow[] = []
  let run: CodeFrame[] = []
  const flush = (index: number) => {
    if (!run.length) return
    const names = [...new Set(run.map(f => libraryName(f.file ?? f.module ?? '')))]
    rows.push({ index, library: { count: run.length, names: names.join(', ') } })
    run = []
  }
  frames.forEach((frame, index) => {
    if (frame.inApp) {
      flush(index)
      rows.push({ frame, index })
    } else run.push(frame)
  })
  flush(frames.length)
  return rows
}

/** The kind of the libraries of a run: `node_modules`, `gems` or `site-packages`. */
const libraryKind = (rows: readonly CodeFrame[]) => {
  const file = rows[0]?.file ?? ''
  return file.includes('node_modules') ? 'node_modules' : file.includes('gems/') ? 'gems' : 'libraries'
}

interface Signature {
  Element: HTMLElement
  Args: {
    type: string
    message: string
    frames: CodeFrame[]
    /** The stack text, for "Raw". */
    raw: string
    service: string
    release: string
    releaseCode: ReleaseCode | null
    hosts?: Record<string, CodeHostKind>
    /** The backend exceptions of the same trace. */
    causes?: StackCause[]
  }
}

/**
 * The stack of an error (FR-16): the frames as rows with the function, the code link and an "in
 * app" badge. "In app" collapses the library frames into one row; "All frames" shows them; "Raw"
 * shows the stack text. The first in-app frame shows its context lines; a click on another frame
 * with context lines opens them. The causes are the exceptions of other services in the same
 * trace.
 */
export default class StackView extends Component<Signature> {
  @tracked mode = 'app'
  /** The open frames, by index. Default: the first in-app frame with context lines. */
  @tracked open: Set<string> | null = null

  setMode = (mode: string) => (this.mode = mode)

  rows = (frames: readonly CodeFrame[]) => stackRows(frames, this.mode === 'all')

  kind = (frames: readonly CodeFrame[], row: StackRow) =>
    libraryKind(frames.slice(row.index - (row.library?.count ?? 0), row.index))

  /** The key of a frame: the stack (`main` or the cause index) and the frame index. */
  key = (stack: string, index: number) => `${stack}:${index}`

  isOpen = (frames: readonly CodeFrame[], stack: string, index: number) => {
    if (this.open) return this.open.has(this.key(stack, index))
    return index === frames.findIndex(f => f.inApp && f.context)
  }

  toggle = (frames: readonly CodeFrame[], stack: string, index: number) => {
    const open = new Set(
      this.open ?? [this.key(stack, frames.findIndex(f => f.inApp && f.context))],
    )
    const key = this.key(stack, index)
    if (open.has(key)) open.delete(key)
    else open.add(key)
    this.open = open
  }

  lineNumber = (start: number, offset: number) => start + offset

  <template>
    <section class="bd-stack-view" aria-label="Stack trace" data-test-stack-view ...attributes>
      <header class="bd-stack-head">
        <p class="bd-stack-title"><b class="bd-mono">{{@type}}</b>: {{@message}} <span class="bd-muted">· {{@service}}{{#if @release}} {{@release}}{{/if}}</span></p>
        <Segmented aria-label="Frames" @value={{this.mode}} @options={{MODES}} @onChange={{this.setMode}} data-test-stack-modes />
      </header>
      {{#if (eq this.mode "raw")}}
        <pre class="bd-stack" aria-label="Raw stack trace" data-test-stack-raw>{{@raw}}</pre>
      {{else}}
        <ol class="bd-frames" data-test-stack-frames>
          {{#each (this.rows @frames) as |row|}}
            {{#if row.library}}
              <li class="bd-frame" data-library data-test-frame><span data-test-frame-summary>{{row.library.count}} frames in {{this.kind @frames row}} ({{row.library.names}})</span></li>
            {{else}}
              <li class="bd-frame" data-test-frame>
                <div class="bd-frame-row">
                  <span class="bd-frame-fn bd-mono" data-test-frame-function>{{if row.frame.function row.frame.function "?"}}</span>
                  {{#if row.frame.file}}<CodeLink @file={{row.frame.file}} @line={{row.frame.line}} @release={{@releaseCode}} @releaseName={{@release}} @hosts={{@hosts}} />{{/if}}
                  {{#if row.frame.inApp}}<span class="bd-pill" data-test-in-app>in app</span>{{/if}}
                  {{#if row.frame.context}}
                    <button type="button" class="bd-button-link bd-frame-code" aria-expanded={{if (this.isOpen @frames "main" row.index) "true" "false"}} {{on "click" (fn this.toggle @frames "main" row.index)}}>Code</button>
                  {{/if}}
                </div>
                {{#if row.frame.context}}
                  {{#if (this.isOpen @frames "main" row.index)}}
                    <div class="bd-code" role="group" tabindex="0" aria-label="Code of {{row.frame.function}}">
                      {{#each row.frame.context.lines as |text i|}}
                        <div data-test-context-line data-line={{this.lineNumber row.frame.context.start i}} data-hit={{if (eq (this.lineNumber row.frame.context.start i) row.frame.context.hit) "true"}}><span>{{this.lineNumber row.frame.context.start i}}</span><span>{{text}}</span></div>
                      {{/each}}
                    </div>
                  {{/if}}
                {{/if}}
              </li>
            {{/if}}
          {{/each}}
        </ol>
        {{#each @causes as |cause|}}
          <section class="bd-cause" data-test-cause>
            <p class="bd-cause-title" data-test-cause-title>Caused by a backend error in the same trace: <b class="bd-mono">{{cause.type}}</b>: {{cause.message}} ({{cause.service}})</p>
            <ol class="bd-frames">
              {{#each (this.rows cause.frames) as |row|}}
                {{#if row.library}}
                  <li class="bd-frame" data-library data-test-frame><span data-test-frame-summary>{{row.library.count}} frames in {{this.kind cause.frames row}} ({{row.library.names}})</span></li>
                {{else}}
                  <li class="bd-frame" data-test-frame>
                    <div class="bd-frame-row">
                      <span class="bd-frame-fn bd-mono" data-test-frame-function>{{if row.frame.function row.frame.function "?"}}</span>
                      {{#if row.frame.file}}<CodeLink @file={{row.frame.file}} @line={{row.frame.line}} @release={{cause.releaseCode}} @releaseName={{cause.release}} @hosts={{@hosts}} />{{/if}}
                      {{#if row.frame.inApp}}<span class="bd-pill" data-test-in-app>in app</span>{{/if}}
                    </div>
                    {{#if row.frame.context}}
                      {{#if (this.isOpen cause.frames cause.service row.index)}}
                        <div class="bd-code" role="group" tabindex="0" aria-label="Code of {{row.frame.function}}">
                          {{#each row.frame.context.lines as |text i|}}
                            <div data-line={{this.lineNumber row.frame.context.start i}} data-hit={{if (eq (this.lineNumber row.frame.context.start i) row.frame.context.hit) "true"}}><span>{{this.lineNumber row.frame.context.start i}}</span><span>{{text}}</span></div>
                          {{/each}}
                        </div>
                      {{/if}}
                    {{/if}}
                  </li>
                {{/if}}
              {{/each}}
            </ol>
          </section>
        {{/each}}
      {{/if}}
    </section>
  </template>
}
