import type { Flag } from '@benchdog-ts/core'

import type { Node, Operator } from './expression-model.ts'

/** A short state of a flag for the list: what decides who gets it. */
export function summarize(flag: Flag): { text: string; tone: 'off' | 'on' | 'partial' } {
  if (flag.enabled === false) return { text: 'Killed', tone: 'off' }
  const g = flag.gates ?? {}
  if (g.boolean) return { text: 'On for everyone', tone: 'on' }
  const parts: string[] = []
  if (g.actors?.length) parts.push(`${g.actors.length} actor${g.actors.length === 1 ? '' : 's'}`)
  if (g.groups?.length) parts.push(`groups: ${g.groups.join(', ')}`)
  if (g.expression != null) parts.push('expression')
  if (flag.rules?.length)
    parts.push(`${flag.rules.length} rule${flag.rules.length === 1 ? '' : 's'}`)
  if (g.percentageOfActors) parts.push(`${g.percentageOfActors}% of actors`)
  if (g.percentageOfTime) parts.push(`${g.percentageOfTime}% of the time`)
  if (flag.fallthrough && 'rollout' in flag.fallthrough) parts.push('rollout')
  return parts.length ? { text: parts.join(' · '), tone: 'partial' } : { text: 'Off', tone: 'off' }
}

/** One line of "Who gets it now": a short lead (a count or a share) and what it counts. */
export interface WhoLine {
  lead: string
  text: string
  /** The line adds detail. It is not a count of actors. */
  muted?: boolean
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Who gets a flag, in plain words, one line for each gate that is set. */
export function whoGetsIt(flag: Flag): WhoLine[] {
  if (flag.enabled === false)
    return [{ lead: 'No one', text: 'The flag is not enabled.', muted: true }]
  const g = flag.gates ?? {}
  if (g.boolean) return [{ lead: 'All', text: 'actors: the flag is on for everyone' }]
  const lines: WhoLine[] = []
  const actors = g.actors?.length ?? 0
  const groups = g.groups ?? []
  if (actors)
    lines.push({ lead: String(actors), text: actors === 1 ? 'actor by id' : 'actors by id' })
  if (groups.length)
    lines.push({
      lead: String(groups.length),
      text: `${groups.length === 1 ? 'group' : 'groups'}: ${groups.join(', ')}`,
    })
  if (g.percentageOfActors)
    lines.push({
      lead: `${g.percentageOfActors}%`,
      text: actors || groups.length ? 'of all other actors' : 'of all actors',
    })
  if (g.percentageOfTime) lines.push({ lead: `${g.percentageOfTime}%`, text: 'of all checks' })
  const more = [
    ...(g.expression != null ? ['1 expression gate'] : []),
    ...(flag.rules?.length ? [count(flag.rules.length, 'rule')] : []),
  ]
  if (more.length) lines.push({ lead: '+', text: more.join(', '), muted: true })
  return lines.length ? lines : [{ lead: 'No one', text: 'No gate is set.', muted: true }]
}

const VERBS: Record<Operator, string> = {
  Equal: 'is',
  NotEqual: 'is not',
  GreaterThan: 'is more than',
  GreaterThanOrEqualTo: 'is at least',
  LessThan: 'is less than',
  LessThanOrEqualTo: 'is at most',
}
const TIMES: Record<Operator, string> = {
  Equal: 'at',
  NotEqual: 'not at',
  GreaterThan: 'after',
  GreaterThanOrEqualTo: 'from',
  LessThan: 'before',
  LessThanOrEqualTo: 'until',
}

function phrase(node: Node, inAny = false): string {
  switch (node.kind) {
    case 'raw':
      return 'a JSON expression matches'
    case 'group': {
      if (node.children.length === 0) return 'no condition'
      const all = node.op === 'All'
      // "for 25% of actors" and "from <time>" read well after a comma, with no "and".
      const join = (c: Node) =>
        !all ? ' or ' : c.kind === 'percentage' || c.kind === 'time' ? ', ' : ', and '
      const text = node.children.map((c, i) => `${i ? join(c) : ''}${phrase(c, !all)}`).join('')
      // An `All` in an `Any` gets brackets, so "a or b, and c" has one meaning.
      return all && inAny && node.children.length > 1 ? `(${text})` : text
    }
    case 'condition':
      return `${node.property || '…'} ${VERBS[node.operator]} ${node.value || '…'}`
    case 'segment':
      return `the actor is in ${node.name || '…'}`
    case 'percentage':
      return `for ${node.percentage || '…'}% of actors${
        node.property === 'flipper_id' ? '' : ` by ${node.property || '…'}`
      }`
    case 'time':
      return `${TIMES[node.operator]} ${node.at || '…'}`
  }
}

/** An expression as one plain sentence: `plan is pro, and country is CA or US.` */
export function inWords(node: Node): string {
  return `${phrase(node)}.`
}
