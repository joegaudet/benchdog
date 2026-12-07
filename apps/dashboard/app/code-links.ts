// The code links of the dashboard (OBSERVE.md section 11.5, FR-15 of the code links PRD). The
// browser builds each link: the server never calls the repository host (NFR-4).
import { codeHost } from '@benchdog-ts/core'
import type { CodeHostKind } from '@benchdog-ts/core'

/** The link to a commit on the repository host, or `null` for a host that is not allowed. */
export function commitUrl(
  repositoryUrl: string,
  commit: string,
  hosts: Readonly<Record<string, CodeHostKind>> = {},
): string | null {
  const host = codeHost(repositoryUrl, hosts)
  if (!host || !/^[0-9a-fA-F]{7,40}$/.test(commit)) return null
  const sha = commit.toLowerCase()
  if (host.kind === 'gitlab') return `${host.base}/-/commit/${sha}`
  if (host.kind === 'bitbucket') return `${host.base}/commits/${sha}`
  return `${host.base}/commit/${sha}`
}
