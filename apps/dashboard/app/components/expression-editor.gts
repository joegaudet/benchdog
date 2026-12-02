import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { guidFor } from '@ember/object/internals'
import type { TOC } from '@ember/component/template-only'
import { Button, Input, Textarea } from '@ember-joinery/ember'

import {
  Condition,
  Group,
  OPERATORS,
  Percentage,
  Raw,
  SYMBOLS,
  SegmentRef,
  TimeCondition,
  fromExpression,
  problems,
  readJson,
  toExpression,
} from '../expression-model.ts'
import type { Node, Operator, ValueType } from '../expression-model.ts'

type Kind = 'condition' | 'group' | 'segment' | 'percentage' | 'time'

const NAMES: Record<Operator, string> = {
  Equal: 'equals',
  NotEqual: 'does not equal',
  GreaterThan: 'is greater than',
  GreaterThanOrEqualTo: 'is at least',
  LessThan: 'is less than',
  LessThanOrEqualTo: 'is at most',
}
const OPERATOR_OPTIONS = OPERATORS.map(op => ({ op, label: `${SYMBOLS[op]} ${NAMES[op]}` }))
const TYPES: ValueType[] = ['string', 'number', 'boolean']

/** A new, empty node of a kind. A new group starts with one condition. */
function make(kind: Kind, parentOp: 'All' | 'Any' = 'Any'): Node {
  switch (kind) {
    case 'condition':
      return new Condition('', 'Equal', 'string', '')
    case 'group':
      return new Group(parentOp === 'All' ? 'Any' : 'All', [make('condition')])
    case 'segment':
      return new SegmentRef('')
    case 'percentage':
      return new Percentage('flipper_id', '')
    case 'time':
      return new TimeCondition('GreaterThanOrEqualTo', '')
  }
}

const value = (event: Event) => (event.target as HTMLSelectElement).value
const eq = (a: unknown, b: unknown) => a === b
const childPath = (path: string, i: number) => `${path}.${i}`
const asGroup = (n: Node) => (n instanceof Group ? n : null)
const asCondition = (n: Node) => (n instanceof Condition ? n : null)
const asSegment = (n: Node) => (n instanceof SegmentRef ? n : null)
const asPercentage = (n: Node) => (n instanceof Percentage ? n : null)
const asTime = (n: Node) => (n instanceof TimeCondition ? n : null)
const asRaw = (n: Node) => (n instanceof Raw ? n : null)
const firstProblem = (raw: Raw) => problems(raw)[0]
/** The segment names, and the current name if it is not one of them, so the select keeps it. */
const segmentOptions = (names: string[], current: string) =>
  current && !names.includes(current) ? [...names, current] : names

interface AddSignature {
  Args: { path: string; onAdd: (kind: Kind) => void }
}

/** The buttons that add a node to a group. */
const AddButtons: TOC<AddSignature> = <template>
  <div class="bd-expr-add" role="group" aria-label="Add to this group" data-test-actions={{@path}}>
    <Button @variant="ghost" @size="sm" data-test-add-condition {{on "click" (fn @onAdd "condition")}}>+ Condition</Button>
    <Button @variant="ghost" @size="sm" data-test-add-group {{on "click" (fn @onAdd "group")}}>+ Group</Button>
    <Button @variant="ghost" @size="sm" data-test-add-segment {{on "click" (fn @onAdd "segment")}}>+ Segment</Button>
    <Button @variant="ghost" @size="sm" data-test-add-percentage {{on "click" (fn @onAdd "percentage")}}>+ Percentage</Button>
    <Button @variant="ghost" @size="sm" data-test-add-time {{on "click" (fn @onAdd "time")}}>+ Time</Button>
  </div>
</template>

interface NodeSignature {
  Args: {
    node: Node
    path: string
    segments: string[]
    readonly: boolean
    onRemove: () => void
  }
}

/** One node of the tree. A group renders its children with this component. */
class ExpressionNode extends Component<NodeSignature> {
  errorId = `${guidFor(this)}-raw-error`

  add = (group: Group, kind: Kind) => {
    group.children = [...group.children, make(kind, group.op)]
  }
  removeChild = (group: Group, child: Node) => {
    group.children = group.children.filter(c => c !== child)
  }
  setOp = (group: Group, event: Event) => {
    group.op = value(event) === 'Any' ? 'Any' : 'All'
  }
  setOperator = (node: Condition | TimeCondition, event: Event) => {
    node.operator = OPERATORS.find(op => op === value(event)) ?? 'Equal'
  }
  setType = (node: Condition, event: Event) => {
    node.type = TYPES.find(t => t === value(event)) ?? 'string'
    // A boolean select shows only true and false, so the value must be one of them.
    if (node.type === 'boolean' && node.value !== 'false') node.value = 'true'
  }
  setProperty = (node: Condition | Percentage, text: string) => (node.property = text)
  setValue = (node: Condition, text: string) => (node.value = text)
  pickValue = (node: Condition, event: Event) => (node.value = value(event))
  pickSegment = (node: SegmentRef, event: Event) => (node.name = value(event))
  setPercentage = (node: Percentage, text: string) => (node.percentage = text)
  setAt = (node: TimeCondition, text: string) => (node.at = text)
  setRaw = (node: Raw, text: string) => (node.text = text)

  <template>
    <div class="bd-expr-node bd-expr-{{@node.kind}}" data-test-node={{@path}}>
      {{#let (asGroup @node) as |group|}}
        {{#if group}}
          <div class="bd-expr-group-head">
            <label class="bd-expr-match">
              Match
              <select class="bd-select" aria-label="Match all or any" data-test-match {{on "change" (fn this.setOp group)}}>
                <option value="All" selected={{eq group.op "All"}}>all</option>
                <option value="Any" selected={{eq group.op "Any"}}>any</option>
              </select>
              of these conditions
            </label>
            {{#unless @readonly}}
              <Button @variant="ghost" @size="sm" aria-label="Remove this group" data-test-remove {{on "click" @onRemove}}>Remove group</Button>
            {{/unless}}
          </div>
          <ol class="bd-expr-children">
            {{#each group.children as |child i|}}
              <li>
                <ExpressionNode
                  @node={{child}}
                  @path={{childPath @path i}}
                  @segments={{@segments}}
                  @readonly={{@readonly}}
                  @onRemove={{fn this.removeChild group child}}
                />
              </li>
            {{else}}
              <li class="bd-expr-empty">This group has no conditions. Add one, or remove the group.</li>
            {{/each}}
          </ol>
          {{#unless @readonly}}
            <AddButtons @path={{@path}} @onAdd={{fn this.add group}} />
          {{/unless}}
        {{/if}}
      {{/let}}

      {{#let (asCondition @node) as |c|}}
        {{#if c}}
          <div class="bd-expr-row">
            <Input
              class="bd-mono bd-expr-property"
              aria-label="Property"
              placeholder="property"
              spellcheck="false"
              data-test-property
              @value={{c.property}}
              @onValueChange={{fn this.setProperty c}}
            />
            <select class="bd-select" aria-label="Operator" data-test-operator {{on "change" (fn this.setOperator c)}}>
              {{#each OPERATOR_OPTIONS as |o|}}
                <option value={{o.op}} selected={{eq c.operator o.op}}>{{o.label}}</option>
              {{/each}}
            </select>
            <select class="bd-select" aria-label="Value type" data-test-value-type {{on "change" (fn this.setType c)}}>
              {{#each TYPES as |t|}}
                <option value={{t}} selected={{eq c.type t}}>{{t}}</option>
              {{/each}}
            </select>
            {{#if (eq c.type "boolean")}}
              <select class="bd-select" aria-label="Value" data-test-value {{on "change" (fn this.pickValue c)}}>
                <option value="true" selected={{eq c.value "true"}}>true</option>
                <option value="false" selected={{eq c.value "false"}}>false</option>
              </select>
            {{else}}
              <Input
                class="bd-expr-value"
                aria-label="Value"
                placeholder={{if (eq c.type "number") "0" "value"}}
                inputmode={{if (eq c.type "number") "decimal"}}
                data-test-value
                @value={{c.value}}
                @onValueChange={{fn this.setValue c}}
              />
            {{/if}}
            {{#unless @readonly}}
              <Button @variant="ghost" @size="sm" aria-label="Remove this condition" data-test-remove {{on "click" @onRemove}}>Remove</Button>
            {{/unless}}
          </div>
        {{/if}}
      {{/let}}

      {{#let (asSegment @node) as |s|}}
        {{#if s}}
          <div class="bd-expr-row">
            <span class="bd-expr-lead">In segment</span>
            <select class="bd-select" aria-label="Segment" data-test-segment-name {{on "change" (fn this.pickSegment s)}}>
              <option value="" selected={{eq s.name ""}} disabled>Pick a segment</option>
              {{#each (segmentOptions @segments s.name) as |name|}}
                <option value={{name}} selected={{eq s.name name}}>{{name}}</option>
              {{/each}}
            </select>
            {{#unless @readonly}}
              <Button @variant="ghost" @size="sm" aria-label="Remove this condition" data-test-remove {{on "click" @onRemove}}>Remove</Button>
            {{/unless}}
          </div>
        {{/if}}
      {{/let}}

      {{#let (asPercentage @node) as |p|}}
        {{#if p}}
          <div class="bd-expr-row">
            <Input
              class="bd-expr-percent"
              aria-label="Percentage of actors"
              inputmode="decimal"
              placeholder="25"
              data-test-percentage-value
              @value={{p.percentage}}
              @onValueChange={{fn this.setPercentage p}}
            />
            <span class="bd-expr-lead">% of actors, by</span>
            <Input
              class="bd-mono bd-expr-property"
              aria-label="Property to bucket by"
              spellcheck="false"
              data-test-percentage-property
              @value={{p.property}}
              @onValueChange={{fn this.setProperty p}}
            />
            {{#unless @readonly}}
              <Button @variant="ghost" @size="sm" aria-label="Remove this condition" data-test-remove {{on "click" @onRemove}}>Remove</Button>
            {{/unless}}
          </div>
        {{/if}}
      {{/let}}

      {{#let (asTime @node) as |t|}}
        {{#if t}}
          <div class="bd-expr-row">
            <span class="bd-expr-lead">Current time</span>
            <select class="bd-select" aria-label="Operator" data-test-operator {{on "change" (fn this.setOperator t)}}>
              {{#each OPERATOR_OPTIONS as |o|}}
                <option value={{o.op}} selected={{eq t.operator o.op}}>{{o.label}}</option>
              {{/each}}
            </select>
            <Input
              class="bd-mono bd-expr-time"
              aria-label="Time (RFC 3339)"
              placeholder="2027-01-01T00:00:00Z"
              spellcheck="false"
              data-test-time
              @value={{t.at}}
              @onValueChange={{fn this.setAt t}}
            />
            {{#unless @readonly}}
              <Button @variant="ghost" @size="sm" aria-label="Remove this condition" data-test-remove {{on "click" @onRemove}}>Remove</Button>
            {{/unless}}
          </div>
        {{/if}}
      {{/let}}

      {{#let (asRaw @node) as |r|}}
        {{#if r}}
          <div class="bd-expr-raw">
            <Textarea
              class="bd-mono"
              aria-label="Expression as JSON"
              aria-invalid={{if (firstProblem r) "true"}}
              aria-describedby={{this.errorId}}
              spellcheck="false"
              data-test-raw
              @value={{r.text}}
              @onValueChange={{fn this.setRaw r}}
            />
            <div class="bd-expr-raw-foot">
              {{#if (firstProblem r)}}
                <p class="bd-expr-error" id={{this.errorId}} data-test-raw-error>{{firstProblem r}}</p>
              {{else}}
                <p class="bd-muted" id={{this.errorId}}>JSON: the visual editor cannot show this part.</p>
              {{/if}}
              {{#unless @readonly}}
                <Button @variant="ghost" @size="sm" aria-label="Remove this expression" data-test-remove {{on "click" @onRemove}}>Remove</Button>
              {{/unless}}
            </div>
          </div>
        {{/if}}
      {{/let}}
    </div>
  </template>
}

interface Signature {
  Args: {
    root: Node | null
    onChange: (root: Node | null) => void
    segments: string[]
    readonly: boolean
    /** The text when there is no expression. */
    empty: string
  }
}

/** A visual editor for one expression, with a switch to its JSON. */
export default class ExpressionEditor extends Component<Signature> {
  @tracked message = ''

  get isRaw() {
    return this.args.root instanceof Raw
  }

  get isGroup() {
    return this.args.root instanceof Group
  }

  start = () => this.args.onChange(make('group', 'Any'))
  clear = () => this.args.onChange(null)

  /** A root that is not a group becomes the first child of an `All` group. */
  wrap = (kind: Kind) => {
    if (this.args.root) this.args.onChange(new Group('All', [this.args.root, make(kind, 'All')]))
  }

  toggle = () => {
    const root = this.args.root
    if (!root) return
    if (root instanceof Raw) {
      const read = readJson(root.text)
      if ('error' in read) {
        this.message = `Fix the JSON first: ${read.error}`
        return
      }
      const node = fromExpression(read.expression)
      if (node instanceof Raw) {
        this.message = 'The visual editor cannot show this expression. Edit it as JSON.'
        return
      }
      this.message = ''
      this.args.onChange(node)
      return
    }
    const found = problems(root)
    if (found.length) {
      this.message = `Fix the problems first: ${found.join(' ')}`
      return
    }
    this.message = ''
    this.args.onChange(new Raw(JSON.stringify(toExpression(root), null, 2)))
  }

  <template>
    <div class="bd-expr" data-test-expression>
      {{#if @root}}
        <ExpressionNode @node={{@root}} @path="root" @segments={{@segments}} @readonly={{@readonly}} @onRemove={{this.clear}} />
        <div class="bd-expr-foot">
          {{#unless this.isGroup}}
            {{#unless this.isRaw}}
              {{#unless @readonly}}
                <AddButtons @path="top" @onAdd={{this.wrap}} />
              {{/unless}}
            {{/unless}}
          {{/unless}}
          <Button @variant="outline" @size="sm" class="bd-expr-toggle" data-test-json-toggle {{on "click" this.toggle}}>
            {{if this.isRaw "Visual editor" "Edit as JSON"}}
          </Button>
        </div>
        {{#if this.message}}
          <p class="bd-expr-error" role="status" data-test-json-message>{{this.message}}</p>
        {{/if}}
      {{else}}
        <p class="bd-empty">{{@empty}}</p>
        {{#unless @readonly}}
          <Button @variant="outline" @size="sm" data-test-start {{on "click" this.start}}>Add conditions</Button>
        {{/unless}}
      {{/if}}
    </div>
  </template>
}
