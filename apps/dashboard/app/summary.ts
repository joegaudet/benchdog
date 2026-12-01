import type { Flag } from '@benchdog-ts/core'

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
