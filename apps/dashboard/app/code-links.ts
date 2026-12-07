// The code links of the dashboard (OBSERVE.md section 11.5, FR-15 of the code links PRD). The
// browser builds each link: the server never calls the repository host (NFR-4).
import { codeHost, hostLink, inApp, mapPath, sourcePath } from '@benchdog-ts/core'
import type { CodeHostKind, PathMap } from '@benchdog-ts/core'

import { EDITORS, editorLink } from './editor-links.ts'
import type { EditorId } from './editor-links.ts'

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

/** The code metadata of a release, as the API gives it. */
export interface ReleaseCode {
  repositoryUrl?: string
  commit?: string
  pathMaps: PathMap[]
}

/** The editor of the viewer and the folder of their checkout. */
export interface EditorChoice {
  id: EditorId
  root: string
}

export interface CodeLinkInput {
  /** The file of the frame, span or record. */
  file: string
  line?: number
  /** The release name, for the hint. */
  releaseName?: string
  /** The code metadata of the service and release, or `null`. */
  release: ReleaseCode | null
  /** More code hosts of the server config. */
  hosts?: Readonly<Record<string, CodeHostKind>>
  /** The editor, or `null` when the viewer has no folder. */
  editor: EditorChoice | null
}

export interface CodeLinkTarget {
  /** The path in the repository: the path maps of the release applied. */
  path: string
  line?: number
  inApp: boolean
  /** The link on the repository host, or `null` (NFR-4). */
  host: { url: string; name: string } | null
  editor: { url: string; name: string } | null
  /** What to do to get a host link, or `''`. */
  hint: string
}

const HOST_NAMES: Record<CodeHostKind, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
}

/**
 * The code link of a file and a line (FR-15): the link on the repository host at the commit of
 * the release, with the path maps of the service, and the link that opens the file in the editor.
 * A library file gets no host link. With no repository, the path shows as text, with a hint.
 */
export function codeLink(input: CodeLinkInput): CodeLinkTarget {
  const path = mapPath(sourcePath(input.file), input.release?.pathMaps ?? [])
  const app = inApp(input.file) && inApp(path)
  const line = input.line ?? 1
  const repo = input.release?.repositoryUrl ?? ''
  const commit = input.release?.commit ?? ''
  const kind = codeHost(repo, input.hosts ?? {})?.kind
  const url = app && kind ? hostLink(repo, commit, path, line, input.hosts ?? {}) : null
  const editor = input.editor?.root
    ? {
        url: editorLink(input.editor.id, input.editor.root, path, line),
        name: EDITORS.find(e => e.id === input.editor!.id)?.name ?? input.editor.id,
      }
    : null
  return {
    path,
    ...(input.line ? { line: input.line } : {}),
    inApp: app,
    host: url && kind ? { url, name: HOST_NAMES[kind] } : null,
    editor,
    hint:
      app && !url
        ? `Set the repository of release ${input.releaseName || '(no release)'} to link to GitHub`
        : '',
  }
}

/**
 * The library of a file: the package after `node_modules/`, the gem with no version, or the
 * module after `site-packages/`.
 */
export function libraryName(file: string): string {
  const npm = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file)
  if (npm) return npm[1]!
  const gem = /gems\/([^/]+?)-\d[^/]*\//.exec(file)
  if (gem) return gem[1]!
  const py = /(?:site|dist)-packages\/([^/]+)/.exec(file)
  if (py) return py[1]!
  return file.split('/').filter(Boolean)[0] ?? file
}
