import { readFile, readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

/** Options for {@link uploadSourceMaps}. */
export interface UploadOptions {
  /** The admin API URL, for example `https://shop.example/benchdog/api`. */
  api: string
  environment: string
  /** The release: the `release` of the RUM, `service.version`. */
  release: string
  /** The build directory with the `.map` files. */
  dir: string
  /** The URL path of the build directory, for example `assets/`. Default `''`. */
  prefix?: string
  token?: string
  /** The audit reason. Default `Upload the source maps of <release>`. */
  reason?: string
  fetch?: typeof globalThis.fetch
}

async function* mapFiles(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* mapFiles(path)
    else if (entry.isFile() && entry.name.endsWith('.js.map')) yield path
  }
}

/**
 * Uploads each `.js.map` file under `dir` to `PUT /observe/releases/<release>/sourcemaps`. The
 * file of a map is its path under `dir` with no `.map`, after `prefix`. Gives the uploaded files.
 */
export async function uploadSourceMaps(options: UploadOptions): Promise<string[]> {
  const send = options.fetch ?? globalThis.fetch
  const base = options.api.replace(/\/$/, '')
  const prefix = (options.prefix ?? '').replace(/^\/+/, '')
  const uploaded: string[] = []
  const paths: string[] = []
  for await (const path of mapFiles(options.dir)) paths.push(path)
  for (const path of paths.sort()) {
    const file = `${prefix}${relative(options.dir, path)
      .split(sep)
      .join('/')
      .replace(/\.map$/, '')}`
    const response = await send(
      `${base}/observe/releases/${encodeURIComponent(options.release)}/sourcemaps`,
      {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        },
        body: JSON.stringify({
          environment: options.environment,
          file,
          map: await readFile(path, 'utf8'),
          reason: options.reason ?? `Upload the source maps of ${options.release}`,
        }),
      },
    )
    if (!response.ok) {
      const problem = (await response.json().catch(() => ({}))) as { title?: string }
      throw new Error(`${file}: the API answered ${response.status} ${problem.title ?? ''}`.trim())
    }
    uploaded.push(file)
  }
  return uploaded
}
