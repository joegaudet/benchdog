// The code metadata of a release (`PUT /observe/releases/:release`, FR-11 of the code links PRD).
import { COMMIT } from '@benchdog-ts/core'
import type { PathMap, ReleaseCodeRecord } from '@benchdog-ts/core'

/** The most path maps of one service in one release. */
export const MAX_PATH_MAPS = 20
/** The most characters of the `from` and the `to` of a path map. */
export const MAX_PATH_MAP_CHARS = 200

const PATH_MAPS = `"pathMaps" has at most ${MAX_PATH_MAPS} maps, each with "from" and "to" of ${MAX_PATH_MAP_CHARS} characters or less`

const isPathMap = (value: unknown): value is PathMap => {
  if (typeof value !== 'object' || value === null) return false
  const { from, to } = value as Record<string, unknown>
  return (
    typeof from === 'string' &&
    typeof to === 'string' &&
    from.length > 0 &&
    from.length <= MAX_PATH_MAP_CHARS &&
    to.length <= MAX_PATH_MAP_CHARS
  )
}

const isHttps = (value: string) => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.host !== '' && !url.username && !url.password
  } catch {
    return false
  }
}

/** Why a body is not valid code metadata, or `null`. */
export function releaseCodeProblem(body: Record<string, unknown>): string | null {
  const { service, repositoryUrl, commit, pathMaps } = body
  if (typeof service !== 'string' || service.trim() === '' || service.length > 200) {
    return '"service" is required'
  }
  if (
    repositoryUrl !== undefined &&
    (typeof repositoryUrl !== 'string' || !isHttps(repositoryUrl))
  ) {
    return '"repositoryUrl" must be an https URL'
  }
  if (commit !== undefined && (typeof commit !== 'string' || !COMMIT.test(commit))) {
    return '"commit" must be 7 to 40 hex digits'
  }
  if (
    pathMaps !== undefined &&
    (!Array.isArray(pathMaps) || pathMaps.length > MAX_PATH_MAPS || !pathMaps.every(isPathMap))
  ) {
    return PATH_MAPS
  }
  return null
}

/** The record of a valid body. */
export function releaseCodeRecord(
  release: string,
  body: Record<string, unknown>,
): ReleaseCodeRecord {
  return {
    release,
    service: (body.service as string).trim(),
    ...(typeof body.repositoryUrl === 'string'
      ? { repositoryUrl: body.repositoryUrl.replace(/\/+$/, '').replace(/\.git$/, '') }
      : {}),
    ...(typeof body.commit === 'string' ? { commit: body.commit.toLowerCase() } : {}),
    pathMaps: ((body.pathMaps as PathMap[] | undefined) ?? []).map(m => ({
      from: m.from,
      to: m.to,
    })),
    updatedAt: new Date().toISOString(),
  }
}
