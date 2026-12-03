import '@harnessed-ts/should/register'

import { readFileSync } from 'node:fs'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import type { ObserveRules } from '@benchdog-ts/core'
import { describe, it } from 'vitest'

import { COMPOSE_COLLECTOR, collectorConfig, collectorYaml, re2Pattern } from '../src/index.js'
import type { CollectorOptions } from '../src/index.js'

const SALT = '0123456789abcdef0123456789abcdef'
const clickhouse = { endpoint: 'tcp://clickhouse:9000', database: 'benchdog' }

/** The Collector config compiler, as a harness. */
class CollectorConfigHarness extends ComponentHarness {
  static create(): CollectorConfigHarness {
    return new CollectorConfigHarness({ driver: 'none' })
  }

  /** The processors of a pipeline, in order. */
  async pipeline(options: CollectorOptions, name: string): Promise<string[]> {
    const pipeline = collectorConfig(options).service.pipelines[name]
    return pipeline
      ? [...pipeline.receivers, '|', ...pipeline.processors, '|', ...pipeline.exporters]
      : []
  }

  async processor(options: CollectorOptions, name: string): Promise<unknown> {
    return collectorConfig(options).processors[name] ?? null
  }

  async exporter(options: CollectorOptions, name: string): Promise<unknown> {
    return collectorConfig(options).exporters[name] ?? null
  }

  /** The error message of the compiler, or `''`. */
  async error(options: CollectorOptions): Promise<string> {
    try {
      collectorConfig(options)
      return ''
    } catch (e) {
      return (e as Error).message
    }
  }

  async re2(pattern: string): Promise<string> {
    return re2Pattern(pattern)
  }

  async yaml(options: CollectorOptions): Promise<string> {
    return collectorYaml(options)
  }
}
Harness({ host: testId('benchdog-collector-config') as Selector })(
  CollectorConfigHarness as abstract new (
    env: EnvConfig,
    parentScope?: readonly Selector[],
  ) => unknown,
  undefined as never,
)

const compiler = CollectorConfigHarness.create()
const withRules = (rules: ObserveRules): CollectorOptions => ({ clickhouse, rules })

describe('pipelines', () => {
  it('sends traces through tail sampling to ClickHouse', async () => {
    await compiler
      .pipeline({ clickhouse }, 'traces')
      .should.eql([
        'otlp',
        '|',
        'memory_limiter',
        'transform/benchdog',
        'tail_sampling',
        '|',
        'clickhouse',
      ])
  })

  it('sends log records with an event name to the events table', async () => {
    await compiler
      .pipeline({ clickhouse }, 'logs')
      .should.eql(['otlp', '|', 'memory_limiter', 'transform/benchdog', '|', 'routing/events'])
    await compiler
      .pipeline({ clickhouse }, 'logs/events')
      .should.eql(['routing/events', '|', '|', 'clickhouse/events'])
    await compiler.exporter({ clickhouse }, 'clickhouse/events').should.eql({
      endpoint: 'tcp://clickhouse:9000',
      database: 'benchdog',
      create_schema: false,
      logs_table_name: 'bd_events',
      sending_queue: { batch: { flush_timeout: '5s', min_size: 10000 } },
    })
  })

  it('puts the redaction processors before sampling, in each pipeline', async () => {
    const options = withRules({
      salt: SALT,
      redact: [
        { id: 'k', keys: ['password'], action: 'drop' },
        { id: 'h', detect: ['email'], action: 'hash' },
        { id: 'm', pattern: 'ORD-[0-9]{6}', action: 'mask' },
      ],
    })
    await compiler
      .pipeline(options, 'traces')
      .should.eql([
        'otlp',
        '|',
        'memory_limiter',
        'transform/benchdog',
        'redaction/benchdog_hash',
        'redaction/benchdog_mask',
        'tail_sampling',
        '|',
        'clickhouse',
      ])
    await compiler
      .pipeline(options, 'logs')
      .should.eql([
        'otlp',
        '|',
        'memory_limiter',
        'transform/benchdog',
        'redaction/benchdog_hash',
        'redaction/benchdog_mask',
        '|',
        'routing/events',
      ])
  })
})

describe('redaction rules', () => {
  it('flattens nested attributes, and compiles a key drop to delete_matching_keys', async () => {
    const drop =
      'delete_matching_keys(attributes, "(?i)^(?:.*\\\\.)?(?:password|api\\\\.key)(?:\\\\..*)?$")'
    const statements = (target: string) => [
      `flatten(${target})`,
      drop.replace('attributes', target),
    ]
    await compiler
      .processor(
        withRules({ redact: [{ id: 'k', keys: ['password', 'api.key'], action: 'drop' }] }),
        'transform/benchdog',
      )
      .should.eql({
        error_mode: 'ignore',
        trace_statements: [
          { context: 'resource', statements: statements('resource.attributes') },
          { context: 'span', statements: statements('span.attributes') },
        ],
        log_statements: [
          { context: 'resource', statements: statements('resource.attributes') },
          { context: 'log', statements: statements('log.attributes') },
        ],
        metric_statements: [
          { context: 'resource', statements: statements('resource.attributes') },
          { context: 'datapoint', statements: statements('datapoint.attributes') },
        ],
      })
  })

  it('flattens the attributes with no rules', async () => {
    await compiler.processor({ clickhouse }, 'transform/benchdog').should.eql({
      error_mode: 'ignore',
      trace_statements: [
        { context: 'resource', statements: ['flatten(resource.attributes)'] },
        { context: 'span', statements: ['flatten(span.attributes)'] },
      ],
      log_statements: [
        { context: 'resource', statements: ['flatten(resource.attributes)'] },
        { context: 'log', statements: ['flatten(log.attributes)'] },
      ],
      metric_statements: [
        { context: 'resource', statements: ['flatten(resource.attributes)'] },
        { context: 'datapoint', statements: ['flatten(datapoint.attributes)'] },
      ],
    })
  })

  it('compiles hash rules to a redaction processor with the HMAC of the salt', async () => {
    await compiler
      .processor(
        withRules({
          salt: SALT,
          redact: [
            { id: 'k', keys: ['user.id'], action: 'hash' },
            { id: 'v', pattern: 'ORD-[0-9]{6}', action: 'hash' },
          ],
        }),
        'redaction/benchdog_hash',
      )
      .should.eql({
        allow_all_keys: true,
        blocked_key_patterns: ['(?i)^(?:.*\\.)?(?:user\\.id)(?:\\..*)?$'],
        blocked_values: ['ORD-[0-9]{6}'],
        hash_function: 'hmac-sha256',
        hmac_key: SALT,
        summary: 'silent',
      })
  })

  it('compiles mask rules, and value drop rules, to a masking processor', async () => {
    await compiler
      .processor(
        withRules({
          redact: [
            { id: 'k', keys: ['card'], action: 'mask' },
            { id: 'v', detect: ['jwt', 'email'], action: 'drop' },
          ],
        }),
        'redaction/benchdog_mask',
      )
      .should.eql({
        allow_all_keys: true,
        blocked_key_patterns: ['(?i)^(?:.*\\.)?(?:card)(?:\\..*)?$'],
        blocked_values: [
          '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}',
          'eyJ[A-Za-z0-9_-]+\\.eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]*',
        ],
        masking_string: '[REDACTED]',
        summary: 'silent',
      })
  })

  it('leaves out the redaction processors that no rule needs', async () => {
    await compiler.processor({ clickhouse }, 'redaction/benchdog_hash').should.be.null()
    await compiler.processor({ clickhouse }, 'redaction/benchdog_mask').should.be.null()
  })

  it('refuses a hash rule with a salt of less than 32 bytes', async () => {
    await compiler
      .error(withRules({ salt: 's3cret', redact: [{ id: 'k', keys: ['id'], action: 'hash' }] }))
      .should.equal(
        'The Collector hash (hmac-sha256) needs a salt of 32 bytes or more. The salt has 6 bytes.',
      )
    await compiler
      .error(withRules({ redact: [{ id: 'k', keys: ['id'], action: 'mask' }] }))
      .should.equal('')
  })

  it('removes lookaround from a detector, because RE2 has none', async () => {
    await compiler.re2('(?<![0-9.])[0-9]+(?![0-9]|\\.[0-9])').should.equal('[0-9]+')
    await compiler.re2('ID\\([0-9]+\\)').should.equal('ID\\([0-9]+\\)')
  })
})

describe('sampling', () => {
  it('keeps errors, slow traces, replay traces and a percentage of the rest', async () => {
    await compiler
      .processor({ clickhouse, sampling: { keepPercent: 25, slowMs: 500 } }, 'tail_sampling')
      .should.eql({
        decision_wait: '10s',
        num_traces: 100000,
        expected_new_traces_per_sec: 1000,
        decision_cache: { sampled_cache_size: 500000, non_sampled_cache_size: 500000 },
        policies: [
          { name: 'errors', type: 'status_code', status_code: { status_codes: ['ERROR'] } },
          { name: 'slow', type: 'latency', latency: { threshold_ms: 500 } },
          {
            name: 'replay',
            type: 'ottl_condition',
            ottl_condition: {
              error_mode: 'ignore',
              span: ['span.attributes["benchdog.replay"] == true'],
            },
          },
          { name: 'rest', type: 'probabilistic', probabilistic: { sampling_percentage: 25 } },
        ],
      })
  })
})

it('collector/otelcol.yaml is the compiled config for docker compose', async () => {
  const committed = readFileSync(
    new URL('../../../collector/otelcol.yaml', import.meta.url),
    'utf8',
  )
  await compiler.yaml(COMPOSE_COLLECTOR).should.equal(committed)
})
