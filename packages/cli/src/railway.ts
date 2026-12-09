/** The image of `collector/docker-compose.yml`. A test checks that the two are the same. */
const CLICKHOUSE_IMAGE = 'clickhouse/clickhouse-server:26.8.41.14'

/** The private network host of the `clickhouse` service of the spec. */
export const RAILWAY_CLICKHOUSE_HOST = 'clickhouse.railway.internal'

export interface RailwaySpecOptions {
  projectId: string
  environmentId: string
  /** The ClickHouse password of the `benchdog` user. */
  password: string
  /** The Collector config, from `collectorYaml`. */
  collectorYaml: string
  /** A custom domain for the Collector. */
  domain?: string
}

/**
 * A Railyard spec (`railyard deploy <spec.json>`) for Benchdog Observe on Railway: ClickHouse
 * with a volume, and the Collector. The Collector reads its config from a variable, because
 * `collector/railway.Dockerfile` starts it with `--config=env:BENCHDOG_COLLECTOR_CONFIG`.
 */
export function railwaySpec(options: RailwaySpecOptions) {
  return {
    projectId: options.projectId,
    environmentId: options.environmentId,
    services: {
      clickhouse: {
        image: CLICKHOUSE_IMAGE,
        variables: {
          CLICKHOUSE_USER: 'benchdog',
          CLICKHOUSE_PASSWORD: options.password,
          CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT: '1',
        },
        volume: { mountPath: '/var/lib/clickhouse' },
        // Public, so that migrate and a host app off Railway can reach the HTTP interface.
        domain: { port: 8123 },
      },
      collector: {
        // shortcut: Railyard has no start command, so Railway builds a Dockerfile from the repo.
        repo: 'joegaudet/benchdog',
        variables: {
          RAILWAY_DOCKERFILE_PATH: 'collector/railway.Dockerfile',
          PORT: '4318',
          CLICKHOUSE_USER: '${{clickhouse.CLICKHOUSE_USER}}',
          CLICKHOUSE_PASSWORD: '${{clickhouse.CLICKHOUSE_PASSWORD}}',
          BENCHDOG_COLLECTOR_CONFIG: options.collectorYaml,
        },
        domain: { port: 4318, ...(options.domain ? { custom: options.domain } : {}) },
      },
    },
  }
}
