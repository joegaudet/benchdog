import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { Button, Input } from '@ember-joinery/ember'
import type { Flag, Gates, Rule, Serve } from '@benchdog-ts/core'

import ExpressionEditor from './expression-editor.gts'
import { Condition, Group, fromExpression, problems, toExpression } from '../expression-model.ts'
import type { Node } from '../expression-model.ts'

/** A rule as the editor holds it. */
class RuleDraft {
  @tracked id: string
  @tracked expression: Node | null
  @tracked serve: Serve
  constructor(id: string, expression: Node | null, serve: Serve) {
    this.id = id
    this.expression = expression
    this.serve = serve
  }
}

/** The expression gate and the rules of a flag, as the editor holds them. */
class Targeting {
  @tracked expression: Node | null
  @tracked rules: RuleDraft[]
  @tracked reason = ''
  /** The problems that the last save found. */
  @tracked shown: string[] = []

  constructor(flag: Flag) {
    const e = flag.gates?.expression
    this.expression = e === undefined || e === null ? null : fromExpression(e)
    this.rules = (flag.rules ?? []).map(
      r => new RuleDraft(r.id, fromExpression(r.expression), r.serve),
    )
  }

  problems(): string[] {
    const found = new Set(problems(this.expression))
    const ids = this.rules.map(r => r.id.trim())
    if (ids.some(id => !id)) found.add('Each rule needs an id.')
    if (new Set(ids).size !== ids.length) found.add('Each rule needs its own id.')
    for (const rule of this.rules) {
      if (!rule.expression) found.add('Each rule needs a condition.')
      for (const p of problems(rule.expression)) found.add(p)
    }
    if (!this.reason.trim()) found.add('Say why you make this change. It goes in the audit log.')
    return [...found]
  }

  /** The flag with this expression gate and these rules. Other fields stay as they are. */
  apply(flag: Flag): Flag {
    const gates: Gates = { ...flag.gates }
    if (this.expression) gates.expression = toExpression(this.expression)
    else delete gates.expression
    const rules: Rule[] = this.rules.map(r => ({
      id: r.id,
      expression: toExpression(r.expression!),
      serve: r.serve,
    }))
    const { gates: _gates, rules: _rules, ...rest } = flag
    return {
      ...rest,
      ...(Object.keys(gates).length ? { gates } : {}),
      ...(rules.length ? { rules } : {}),
    }
  }
}

const rollout = (serve: Serve) =>
  'rollout' in serve ? serve.rollout.map(r => `${r.variation} ${r.weight}%`).join(', ') : ''
const eq = (a: unknown, b: unknown) => a === b
const isRollout = (serve: Serve) => 'rollout' in serve
const first = (i: number) => i === 0
const plusOne = (i: number) => i + 1

interface Signature {
  Args: {
    flag: Flag
    segments: string[]
    readonly: boolean
    onSave: (flag: Flag, reason: string) => Promise<void>
  }
}

/** The expression gate and the ordered rules of a flag. One save writes both. */
export default class TargetingEditor extends Component<Signature> {
  #model: Targeting | undefined
  #modelFor: Flag | undefined

  /** The model. It is made again when the route loads a new version of the flag. */
  get model(): Targeting {
    if (this.#modelFor !== this.args.flag) {
      this.#model = new Targeting(this.args.flag)
      this.#modelFor = this.args.flag
    }
    return this.#model!
  }

  get variations(): string[] {
    return this.args.flag.variations?.map(v => v.key) ?? ['off', 'on']
  }

  /** The variation keys, and the current one if it is not one of them, so the select keeps it. */
  serveOptions = (serve: Serve) =>
    'variation' in serve && !this.variations.includes(serve.variation)
      ? [...this.variations, serve.variation]
      : this.variations

  servedKey = (serve: Serve) => ('variation' in serve ? serve.variation : '')

  setExpression = (root: Node | null) => (this.model.expression = root)
  setRuleExpression = (rule: RuleDraft, root: Node | null) => (rule.expression = root)
  setId = (rule: RuleDraft, id: string) => (rule.id = id)
  setServe = (rule: RuleDraft, event: Event) =>
    (rule.serve = { variation: (event.target as HTMLSelectElement).value })
  setReason = (reason: string) => (this.model.reason = reason)

  addRule = () => {
    const ids = new Set(this.model.rules.map(r => r.id))
    let n = 1
    while (ids.has(`rule-${n}`)) n++
    const serve = { variation: this.args.flag.onVariation ?? 'on' }
    const expression = new Group('All', [new Condition('', 'Equal', 'string', '')])
    this.model.rules = [...this.model.rules, new RuleDraft(`rule-${n}`, expression, serve)]
  }

  removeRule = (rule: RuleDraft) => {
    this.model.rules = this.model.rules.filter(r => r !== rule)
  }

  move = (from: number, by: number) => {
    const rules = [...this.model.rules]
    const [rule] = rules.splice(from, 1)
    rules.splice(from + by, 0, rule!)
    this.model.rules = rules
  }

  isLast = (i: number) => i === this.model.rules.length - 1

  save = async () => {
    const model = this.model
    model.shown = model.problems()
    if (model.shown.length) return
    await this.args.onSave(model.apply(this.args.flag), model.reason)
  }

  <template>
    <section class="bd-card bd-card-padded" data-test-targeting aria-labelledby="bd-targeting-title">
      <div class="bd-card-header">
        <h2 id="bd-targeting-title">Targeting</h2>
        <p class="bd-subtitle">Conditions on actor properties. The expression gate turns the flag on; each rule serves a variation. The first rule that matches wins.</p>
      </div>
      <fieldset class="bd-fieldset" disabled={{@readonly}}>
        <div class="bd-targeting-block" data-test-expression-gate>
          <h3>Expression gate</h3>
          <p class="bd-subtitle">The flag is on for actors who match.</p>
          <ExpressionEditor
            @root={{this.model.expression}}
            @onChange={{this.setExpression}}
            @segments={{@segments}}
            @readonly={{@readonly}}
            @empty="No expression gate."
          />
        </div>

        <div class="bd-targeting-block">
          <h3>Rules</h3>
          <p class="bd-subtitle">Checked in order, after the gates.</p>
          <ol class="bd-rules">
            {{#each this.model.rules as |rule i|}}
              <li class="bd-rule" data-test-rule={{i}}>
                <div class="bd-rule-head">
                  <span class="bd-rule-number" aria-hidden="true">{{plusOne i}}</span>
                  <Input
                    class="bd-mono bd-rule-id"
                    aria-label="Rule id"
                    spellcheck="false"
                    data-test-rule-id
                    @value={{rule.id}}
                    @onValueChange={{fn this.setId rule}}
                  />
                  <span class="bd-expr-lead">serves</span>
                  {{#if (isRollout rule.serve)}}
                    <code class="bd-rollout" data-test-rollout title="Edit a rollout through the API or the CLI.">Rollout: {{rollout rule.serve}}</code>
                  {{else}}
                    <select class="bd-select" aria-label="Variation to serve" data-test-serve {{on "change" (fn this.setServe rule)}}>
                      {{#each (this.serveOptions rule.serve) as |key|}}
                        <option value={{key}} selected={{eq (this.servedKey rule.serve) key}}>{{key}}</option>
                      {{/each}}
                    </select>
                  {{/if}}
                  {{#unless @readonly}}
                    <span class="bd-rule-tools">
                      <Button @variant="ghost" @size="sm" aria-label="Move rule {{rule.id}} up" disabled={{first i}} data-test-move-up {{on "click" (fn this.move i -1)}}>↑</Button>
                      <Button @variant="ghost" @size="sm" aria-label="Move rule {{rule.id}} down" disabled={{this.isLast i}} data-test-move-down {{on "click" (fn this.move i 1)}}>↓</Button>
                      <Button @variant="ghost" @size="sm" aria-label="Remove rule {{rule.id}}" data-test-remove-rule {{on "click" (fn this.removeRule rule)}}>Remove rule</Button>
                    </span>
                  {{/unless}}
                </div>
                <ExpressionEditor
                  @root={{rule.expression}}
                  @onChange={{fn this.setRuleExpression rule}}
                  @segments={{@segments}}
                  @readonly={{@readonly}}
                  @empty="This rule has no conditions."
                />
              </li>
            {{else}}
              <li class="bd-empty">No rules.</li>
            {{/each}}
          </ol>
          {{#unless @readonly}}
            <Button @variant="outline" @size="sm" data-test-add-rule {{on "click" this.addRule}}>+ Add rule</Button>
          {{/unless}}
        </div>
      </fieldset>

      {{#if this.model.shown.length}}
        <ul class="bd-problems" role="alert" data-test-problems>
          {{#each this.model.shown as |p|}}<li>{{p}}</li>{{/each}}
        </ul>
      {{/if}}

      {{#unless @readonly}}
        <div class="bd-actions bd-targeting-save">
          <Input
            aria-label="Reason for the targeting change"
            placeholder="Why do you make this change?"
            data-test-targeting-reason
            @value={{this.model.reason}}
            @onValueChange={{this.setReason}}
          />
          <Button data-test-save-targeting {{on "click" this.save}}>Save targeting</Button>
        </div>
      {{/unless}}
    </section>
  </template>
}
