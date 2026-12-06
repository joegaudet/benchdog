# Benchdog Observe: ClickHouse and Collector research (2026-12-03)

This is the input for Phase 20. A research pass read the sources that the links show. Nobody
ran this DDL or YAML yet. Re-pin the image tags when Phase 20 starts.

Research date: 2026-12-03. All facts come from primary sources. Each section gives the URL.

## 0. Version pins (2-week rule, cutoff 2026-11-19)

| Image                                  | Pin                              | Pushed     | Why                                                                                                                                                                       |
| -------------------------------------- | -------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `otel/opentelemetry-collector-contrib` | **`0.165.0`**                    | 2026-11-07 | Newest stable tag older than 2 weeks. `0.166.0` (pushed 2026-11-25) is the latest stable, but it is too new. `0.165.1` has no Docker tag (only a contrib GitHub release). |
| `clickhouse/clickhouse-server`         | **`26.8.41.14`** (LTS line 26.8) | 2026-11-19 | Newest 26.8 LTS patch that passes the cutoff (exactly 14 days old). 26.8 patches ship almost every day, so re-pin when you start work.                                    |

- Docker tags: https://hub.docker.com/r/otel/opentelemetry-collector-contrib/tags (API: `hub.docker.com/v2/repositories/otel/opentelemetry-collector-contrib/tags/0.165.0`, `.../0.166.0`, `.../0.165.1` returns 404).
- Collector releases: https://github.com/open-telemetry/opentelemetry-collector-releases/releases/tag/v0.165.0 and https://github.com/open-telemetry/opentelemetry-collector-contrib/releases
- ClickHouse LTS: https://github.com/ClickHouse/ClickHouse/releases/tag/v26.8.41.14-lts and https://hub.docker.com/r/clickhouse/clickhouse-server/tags (tag `26.8.41.14`, pushed 2026-11-19T15:17Z).
- ClickStack itself builds its collector on `OTEL_COLLECTOR_VERSION=0.165.0`: https://github.com/ClickHouse/ClickStack/blob/main/docker/otel-collector/Dockerfile
- The exporter DDL in `internal/sqltemplates` is **byte-identical** in v0.165.0 and v0.166.0 for all of these files: `traces_table`, `traces_id_ts_lookup_table`, `traces_id_ts_lookup_mv`, `logs_table`, `metrics_gauge_table`, `metrics_sum_table`, `metrics_histogram_table`, `metrics_summary_table`, `metrics_exp_histogram_table` (checked with `diff`).

## 1. Contrib `clickhouseexporter` (v0.165.0)

Source: https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/v0.165.0/exporter/clickhouseexporter
DDL: https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/v0.165.0/exporter/clickhouseexporter/internal/sqltemplates

Stability: traces and logs `beta`, metrics `alpha`, profiles `development` (README status table).

### 1.1 `otel_traces` (`traces_table.sql`)

```sql
CREATE TABLE IF NOT EXISTS %q.%q %s (
    Timestamp DateTime64(9) CODEC(Delta, ZSTD(3)),
    TraceId String CODEC(ZSTD(3)),
    SpanId String CODEC(ZSTD(3)),
    ParentSpanId String CODEC(ZSTD(3)),
    TraceState String CODEC(ZSTD(3)),
    SpanName LowCardinality(String) CODEC(ZSTD(3)),
    SpanKind LowCardinality(String) CODEC(ZSTD(3)),
    ServiceName LowCardinality(String) CODEC(ZSTD(3)),
    ResourceAttributes Map(LowCardinality(String), String) CODEC(ZSTD(3)),
    ScopeName String CODEC(ZSTD(3)),
    ScopeVersion String CODEC(ZSTD(3)),
    SpanAttributes Map(LowCardinality(String), String) CODEC(ZSTD(3)),
    Duration UInt64 CODEC(ZSTD(3)),
    StatusCode LowCardinality(String) CODEC(ZSTD(3)),
    StatusMessage String CODEC(ZSTD(3)),
    Events Nested (Timestamp DateTime64(9), Name LowCardinality(String),
                   Attributes Map(LowCardinality(String), String)) CODEC(ZSTD(3)),
    Links Nested (TraceId String, SpanId String, TraceState String,
                  Attributes Map(LowCardinality(String), String)) CODEC(ZSTD(3)),
    INDEX idx_trace_id TraceId TYPE bloom_filter(0.001) GRANULARITY 1,
    INDEX idx_res_attr_key mapKeys(ResourceAttributes) TYPE bloom_filter(0.01) GRANULARITY 1,
    INDEX idx_res_attr_value mapValues(ResourceAttributes) TYPE bloom_filter(0.01) GRANULARITY 1,
    INDEX idx_span_attr_key mapKeys(SpanAttributes) TYPE bloom_filter(0.01) GRANULARITY 1,
    INDEX idx_span_attr_value mapValues(SpanAttributes) TYPE bloom_filter(0.01) GRANULARITY 1,
    INDEX idx_duration Duration TYPE minmax GRANULARITY 1
) ENGINE = %s
PARTITION BY toDate(Timestamp)
ORDER BY (ServiceName, SpanName, toDateTime(Timestamp))
%s   -- TTL toDateTime(Timestamp) + toIntervalDay(N) when ttl > 0
SETTINGS index_granularity=8192, ttl_only_drop_parts = 1
```

### 1.2 Trace-id timestamp lookup (`traces_id_ts_lookup_table.sql`, `traces_id_ts_lookup_mv.sql`)

```sql
CREATE TABLE IF NOT EXISTS "<db>"."<traces_table>_trace_id_ts" (
    TraceId String CODEC(ZSTD(3)),
    Start DateTime CODEC(Delta, ZSTD(3)),
    End DateTime CODEC(Delta, ZSTD(3)),
    INDEX idx_trace_id TraceId TYPE bloom_filter(0.01) GRANULARITY 1
) ENGINE = <table_engine>
PARTITION BY toDate(Start)
ORDER BY (TraceId, Start)
<TTL toDateTime(Start) + ...>
SETTINGS index_granularity=8192, ttl_only_drop_parts = 1;

CREATE MATERIALIZED VIEW IF NOT EXISTS "<db>"."<traces_table>_trace_id_ts_mv"
TO "<db>"."<traces_table>_trace_id_ts"
AS SELECT TraceId, min(Timestamp) AS Start, max(Timestamp) AS End
   FROM "<db>"."<traces_table>" WHERE TraceId != '' GROUP BY TraceId;
```

Default names: `otel_traces_trace_id_ts` and `otel_traces_trace_id_ts_mv`. Use: look up `Start`/`End` for a TraceId, then query `otel_traces` with a time filter on the partition key.

### 1.3 `otel_logs` (`logs_table.sql`, Go template)

```sql
CREATE TABLE IF NOT EXISTS {{db}}.{{table}} {{cluster}} (
    `Timestamp` DateTime64(9) CODEC(Delta(8), ZSTD(3)),
    `TraceId` String CODEC(ZSTD(3)),
    `SpanId` String CODEC(ZSTD(3)),
    `TraceFlags` UInt8,
    `SeverityText` LowCardinality(String) CODEC(ZSTD(3)),
    `SeverityNumber` UInt8,
    `ServiceName` LowCardinality(String) CODEC(ZSTD(3)),
    `Body` String CODEC(ZSTD(3)),
    `ResourceSchemaUrl` LowCardinality(String) CODEC(ZSTD(3)),
    `ResourceAttributes` Map(LowCardinality(String), String) CODEC(ZSTD(3)),
    `ScopeSchemaUrl` LowCardinality(String) CODEC(ZSTD(3)),
    `ScopeName` String CODEC(ZSTD(3)),
    `ScopeVersion` LowCardinality(String) CODEC(ZSTD(3)),
    `ScopeAttributes` Map(LowCardinality(String), String) CODEC(ZSTD(3)),
    `LogAttributes` Map(LowCardinality(String), String) CODEC(ZSTD(3)),
    `EventName` String CODEC(ZSTD(3)),
    -- MATERIALIZED from ResourceAttributes, all LowCardinality(String):
    `__otel_materialized_k8s.cluster.name`, `..._k8s.container.name`, `..._k8s.deployment.name`,
    `..._k8s.namespace.name`, `..._k8s.node.name`, `..._k8s.pod.name`, `..._k8s.pod.uid`,
    `__otel_materialized_deployment.environment.name`,
    -- index branch A (ClickHouse >= 26.2, "HasFullTextSearch"):
    INDEX idx_trace_id TraceId TYPE text(tokenizer = 'array'),
    INDEX idx_{res,scope,log}_attr_{key,value} map{Keys,Values}(...) TYPE text(tokenizer = 'array'),
    INDEX idx_lower_body lower(Body) TYPE text(tokenizer = 'splitByNonAlpha')
    -- index branch B (older ClickHouse):
    -- bloom_filter(0.001) on TraceId, bloom_filter(0.01) on map keys/values,
    -- tokenbf_v1(32768,3,0) GRANULARITY 8 on lower(Body),
    -- INDEX idx_event_name EventName TYPE bloom_filter(0.01) GRANULARITY 1
) ENGINE = {{engine}}
PARTITION BY toDate(Timestamp)
ORDER BY (toStartOfFiveMinutes(Timestamp), ServiceName, Timestamp)
{{TTL}}  -- TTL toDateTime(Timestamp) + ...
SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1
```

**Important for Benchdog:** the exporter picks branch A when the server version is 26.2 or later (`versionFullTextSearch = proto.Version{Major: 26, Minor: 2}` in `exporter_logs.go`). Branch A has **no `idx_event_name`**. On the pinned 26.8 server, `create_schema: true` thus makes an `otel_logs` table with no index on `EventName`. Source: https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/v0.165.0/exporter/clickhouseexporter/exporter_logs.go

### 1.4 Metrics tables

Default names: `otel_metrics_gauge`, `otel_metrics_sum`, `otel_metrics_summary`, `otel_metrics_histogram`, `otel_metrics_exp_histogram`.

Common columns: `ResourceAttributes`, `ResourceSchemaUrl`, `ScopeName`, `ScopeVersion`, `ScopeAttributes`, `ScopeDroppedAttrCount UInt32`, `ScopeSchemaUrl`, `ServiceName LowCardinality(String)`, `MetricName LowCardinality(String)`, `MetricDescription`, `MetricUnit`, `Attributes Map(LowCardinality(String), String)`, `StartTimeUnix DateTime CODEC(Delta, ZSTD(3))`, `TimeUnix DateTime CODEC(Delta, ZSTD(3))`, `Flags UInt32`, `Exemplars Nested(FilteredAttributes, TimeUnix, Value, SpanId, TraceId)`. All other columns use `CODEC(ZSTD(3))`.

Type-specific columns:

- gauge: `Value Float64`.
- sum: `Value Float64`, `AggregationTemporality Int32`, `IsMonotonic Boolean`.
- histogram: `Count UInt64 CODEC(Delta, ZSTD(3))`, `Sum`, `BucketCounts Array(UInt64)`, `ExplicitBounds Array(Float64)`, `Min`, `Max`, `AggregationTemporality`.
- summary and exp_histogram: see the `metrics_summary_table.sql` and `metrics_exp_histogram_table.sql` files.

Keys for all five tables:

```
PARTITION BY toDate(TimeUnix)
ORDER BY (ServiceName, MetricName, toStartOfHour(TimeUnix), cityHash64(Attributes), TimeUnix)
TTL toDateTime(TimeUnix) + ...      -- exporter_metrics.go line 75
SETTINGS index_granularity=8192, ttl_only_drop_parts = 1
```

Indexes: bloom_filter(0.01) on keys/values of the three attribute maps, plus `idx_time_minmax TimeUnix TYPE minmax`.

### 1.5 Config options (README "Configuration options")

https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/v0.165.0/exporter/clickhouseexporter/README.md

- `endpoint`, `username`, `password`, `database` (default `default`), `connection_params`.
- `ttl` (default `0` = no TTL). The exporter renders it as `TTL <time> + toIntervalDay|Hour|Minute|Second(n)` (`internal/clickhouse.go` `GenerateTTLExpr`). One TTL applies to all tables of that exporter instance.
- `create_schema` (default **true**): runs DDL for the database and tables at start.
- `logs_table_name` (`otel_logs`), `traces_table_name` (`otel_traces`), `profiles_table_name` (`otel_profiles`), `metrics_tables.{gauge,sum,summary,histogram,exponential_histogram}.name`.
- `cluster_name` (adds `ON CLUSTER`), `table_engine.{name,params}` (default `MergeTree`), `database_engine`.
- `compress` (default `lz4`), `async_insert` (default `true`), `json` (default false; `Map` columns become `JSON`; ClickHouse v25+ recommended).
- `timeout` (5s), `sending_queue` (with `batch: {}`, which replaces the standalone `batch` processor), `retry_on_failure`.
- "Schema management": the README recommends `create_schema: false` for production. Reasons: exporter processes race to create tables, and upgrades are easier. In that mode the exporter sends only `INSERT`. Column names and types must match the `INSERT`. Indexes, TTL, partitions and keys are free to change.
- The exporter runs `DESC TABLE` at start. It detects optional newer columns (for example `EventName`). You add them with `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.

## 2. HyperDX / ClickStack

The repo `hyperdxio/hyperdx` now redirects to **`ClickHouse/ClickStack`**. Latest: `@hyperdx/app@2.47.0`, `@hyperdx/otel-collector@2.47.0` (2026-11-23).
https://github.com/ClickHouse/ClickStack

**It uses the contrib exporter, but not its DDL.**

- The custom collector build includes `exporter/clickhouseexporter`, plus `redactionprocessor`, `tailsamplingprocessor` and `transformprocessor` (https://github.com/ClickHouse/ClickStack/blob/main/packages/otel-collector/builder-config.yaml).
- The exporters have `create_schema: ${env:HYPERDX_OTEL_EXPORTER_CREATE_LEGACY_SCHEMA:-false}` and `ttl: 720h` by default (https://github.com/ClickHouse/ClickStack/blob/main/packages/api/src/opamp/controllers/opampController.ts).
- ClickStack owns its schema as goose migrations in https://github.com/ClickHouse/ClickStack/tree/main/docker/otel-collector/schema/seed and runs them with `packages/otel-collector/cmd/migrate`. Docs: https://clickhouse.com/docs/clickstack/ingesting-data/schemas

**What ClickStack adds on top of the contrib column set** (the same `INSERT` columns stay, so the stock exporter can write):

- `otel_logs` (`00002_otel_logs.sql`):
  - `__hdx_materialized_*` instead of `__otel_materialized_*` (same k8s and `deployment.environment.name` set). The HyperDX UI expects the `__hdx_` prefix.
  - `__hdx_materialized_session.id String MATERIALIZED LogAttributes['session.id']` with `INDEX idx_session_id ... TYPE text(tokenizer='array')`.
  - `ResourceAttributeItems`, `ScopeAttributeItems`, `LogAttributeItems Array(String) ALIAS arrayMap(... concat(k,'=',v) ...)`. Text indexes go on these `k=v` arrays, not on `mapValues`.
  - Text indexes only (no bloom filters). Settings add `enable_block_number_column = 1, enable_block_offset_column = 1`.
  - Same `ORDER BY (toStartOfFiveMinutes(Timestamp), ServiceName, Timestamp)` and `PARTITION BY toDate(Timestamp)`. `TTL toDateTime(Timestamp) + ${LOGS_TTL}`.
- `otel_traces` (`00005_otel_traces.sql`):
  - `Events`/`Links` written as flat `Events.Timestamp Array(...)` columns (the same as `Nested`).
  - `__hdx_materialized_rum.sessionId MATERIALIZED ResourceAttributes['rum.sessionId']`.
  - `SampleRate UInt64 MATERIALIZED greatest(toUInt64OrZero(SpanAttributes['SampleRate']), 1)`. The UI uses this column to re-weight counts after sampling.
  - `*AttributeItems` ALIAS arrays and text indexes, plus `idx_lower_span_name ... text(tokenizer='splitByNonAlpha', preprocessor=lower(SpanName))`.
  - Same `ORDER BY (ServiceName, SpanName, toDateTime(Timestamp))`. TTL is on `toDate(Timestamp)`.
  - ClickStack does not ship the `_trace_id_ts` lookup table.
- **`hyperdx_sessions`** (`00004_hyperdx_sessions.sql`), the session replay table:
  - It is logs-shaped: the contrib `otel_logs` columns minus `EventName`, plus `TimestampTime DateTime DEFAULT toDateTime(Timestamp)`, `__hdx_materialized_session.id` and `__hdx_materialized_rum.sessionId`, with text indexes on both.
  - `PARTITION BY toDate(TimestampTime)`, `PRIMARY KEY (ServiceName, TimestampTime)`, `ORDER BY (ServiceName, TimestampTime, Timestamp)`, `TTL TimestampTime + ${SESSIONS_TTL}`.
  - Write path: a `routing/logs` connector sends a log to pipeline `logs/out-rrweb` when `IsMatch(attributes["rr-web.event"], ".*")`. A second exporter `clickhouse/rrweb` with `logs_table_name: hyperdx_sessions` writes the record (opampController.ts).
  - A `transform/session_id` processor copies `resource.attributes["rum.sessionId"]` into `session.id` on spans and logs when `session.id` is missing (https://github.com/ClickHouse/ClickStack/blob/main/docker/otel-collector/config.yaml).
- Rollups: `otel_logs_kv_rollup_15m` and `otel_traces_kv_rollup_15m` (`SummingMergeTree ORDER BY (ColumnIdentifier, Key, Timestamp, Value)`, filled by MVs). They make attribute key/value facets fast (`00006`, `00007`). `00008_otel_metrics_timeseries.sql` adds a metrics time-series table.
- The collector config uses a `batch` of 10000 with a 5s timeout. Reason: ClickHouse wants fewer, larger inserts.

## 3. SigNoz (brief)

https://github.com/SigNoz/signoz-otel-collector (latest `v0.166.0`, 2026-12-01)

- SigNoz uses **its own exporters**: `exporter/clickhousetracesexporter`, `clickhouselogsexporter`, `signozclickhousemetrics`, `signozclickhousemeter`, `metadataexporter`. Its schema migrator is `cmd/signozschemamigrator` (Go `CreateTableOperation` records, not SQL files).
- `signoz_traces.signoz_index_v3` (https://github.com/SigNoz/signoz-otel-collector/blob/main/cmd/signozschemamigrator/schema_migrator/traces_migrations.go):
  - snake_case columns (`ts_bucket_start UInt64`, `resource_fingerprint`, `timestamp DateTime64(9)`, `trace_id FixedString(32)`, `span_id`, `name`, `kind Int8`, `duration_nano`, `status_code Int16`, `has_error Bool`).
  - Attributes are split by type: `attributes_string`, `attributes_number Map(..., Float64)`, `attributes_bool`, `resources_string`.
  - Promoted columns (`http_url`, `db_name`, `resource_string_service$$name` with a DEFAULT from the map), plus camelCase ALIAS columns for v2 compatibility.
  - `PARTITION BY toDate(timestamp)`, `ORDER BY (ts_bucket_start, resource_fingerprint, has_error, name, timestamp)`, TTL 15 days (`toIntervalSecond(1296000)`).
  - A separate `traces_v3_resource` table maps resource fingerprints. Each local table has a `distributed_*` table.
- `signoz_logs.logs_v2`: `PARTITION BY (toDate(timestamp / 1000000000), _retention_days, _retention_days_cold)`, `ORDER BY (ts_bucket_start, resource_fingerprint, severity_text, timestamp, id)`, TTL on a `_retention_days` column (https://github.com/SigNoz/signoz-otel-collector/blob/main/cmd/signozschemamigrator/schema_migrator/v2_squashed_logs_migration.go).
- **It is not compatible** with the contrib exporter. Column names, types, the resource-fingerprint bucket and the typed maps are all different. The contrib exporter cannot write to SigNoz tables, and SigNoz exporters cannot write to `otel_*` tables.
- Ideas to borrow: `ts_bucket_start` plus a resource fingerprint as the first sort keys (good for many services with many resource sets), typed attribute maps, and `_retention_days` as a column so that one table can have a TTL per tenant.

## 4. Recommendation for Benchdog

### 4.1 Schema ownership: own migrations, `create_schema: false`

Use the contrib exporter **column set as-is**, but write the DDL as Benchdog migrations and set `create_schema: false`. Reasons:

1. The exporter README recommends it for production (no DDL race between collectors, safe upgrades).
2. ClickStack does the same (`create_schema: false` by default, goose migrations).
3. With 26.8 the auto DDL has no `EventName` index (see 1.3). Benchdog stores analytics events in logs, so it needs that index.
4. One exporter `ttl` applies to all tables. Own DDL gives each table its own TTL (for example traces 14d, logs 30d, events 400d, replays 30d).
5. You can add `MATERIALIZED` columns and change sort keys while the exporter `INSERT` still works.

Start from the v0.165.0 `sqltemplates`. Use text indexes (26.8 supports them). Add `__hdx_`-style materialized columns only if HyperDX UI compatibility is a goal; otherwise keep `__otel_`. Keep `otel_traces_trace_id_ts` and its MV. Add a `SampleRate` MATERIALIZED column as ClickStack does, so counts can be re-weighted after tail sampling. Pin the collector version and diff `sqltemplates` on each upgrade.

Assumption below: a resource attribute `benchdog.project_id` names the tenant. It is a MATERIALIZED column so it can be in the sort key. Rename it as you like.

### 4.2 Benchdog tables and sort keys

| Table                                                                   | How written                                                                                                                                                                                                                                                                                            | Engine and key                                                                                                                                      | Notes                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `otel_traces`, `otel_traces_trace_id_ts`, `otel_logs`, `otel_metrics_*` | contrib exporter                                                                                                                                                                                                                                                                                       | contrib keys (1.1-1.4). Optionally prefix `ProjectId`                                                                                               | Add `INDEX idx_event_name EventName TYPE text(tokenizer='array')` or a bloom_filter to `otel_logs`.                                                                                                                                                                                              |
| `bd_events` (analytics events)                                          | 2nd exporter `clickhouse/events` with `logs_table_name: bd_events`. A `routing` connector sends `log.event_name != ""` (or a `benchdog.kind == "event"` attribute) to it                                                                                                                               | `MergeTree`, `PARTITION BY toYYYYMM(Timestamp)`, `ORDER BY (ProjectId, EventName, toDate(Timestamp), DistinctId, Timestamp)`                        | Logs-shaped, so the stock exporter writes it. Add `ProjectId LowCardinality(String) MATERIALIZED ResourceAttributes['benchdog.project_id']`, `DistinctId String MATERIALIZED LogAttributes['user.id']`, `SessionId String MATERIALIZED LogAttributes['session.id']`. Long TTL.                   |
| `bd_exposures` (flag evaluations)                                       | Rows in `bd_events` with `EventName = 'feature_flag.evaluation'` (OTel semconv: `feature_flag.key`, `feature_flag.result.variant`, `feature_flag.context.id`, https://opentelemetry.io/docs/specs/semconv/feature-flags/feature-flags-events/ ; status "Development"). An MV writes the first exposure | `AggregatingMergeTree` (or `ReplacingMergeTree`), `ORDER BY (ProjectId, FlagKey, ContextId)` with `min(Timestamp)` and `argMin(Variant, Timestamp)` | One row per subject per flag. This is the experiment-analysis join key. Keep the raw rows in `bd_events`.                                                                                                                                                                                        |
| `bd_aliases` (identity merge)                                           | Benchdog API (not the collector)                                                                                                                                                                                                                                                                       | `ReplacingMergeTree(Version)`, `ORDER BY (ProjectId, AliasId)` with column `DistinctId`                                                             | Small. Read with `FINAL` or a dictionary.                                                                                                                                                                                                                                                        |
| `bd_consent_log`                                                        | Benchdog API                                                                                                                                                                                                                                                                                           | `MergeTree`, `ORDER BY (ProjectId, SubjectId, Timestamp)`, no TTL (or the legal retention period)                                                   | Append-only audit. Never send it through redaction or sampling. Postgres is also a good fit if Benchdog has it.                                                                                                                                                                                  |
| `bd_issues` (error groups)                                              | MV from `otel_logs` / `otel_traces` where an exception is present, keyed by a fingerprint (hash of type + top frames). The API owns status                                                                                                                                                             | `ReplacingMergeTree(UpdatedAt)`, `ORDER BY (ProjectId, Fingerprint)`                                                                                | Add `bd_issue_counts`: `SummingMergeTree`, `ORDER BY (ProjectId, Fingerprint, toStartOfHour(Timestamp))`.                                                                                                                                                                                        |
| `bd_replays` (session replay chunks)                                    | ClickStack pattern: `routing` connector on an `rr-web.event` (or `benchdog.replay`) attribute, then exporter `clickhouse/replays` with `logs_table_name: bd_replays`                                                                                                                                   | `MergeTree`, `PARTITION BY toDate(Timestamp)`, `ORDER BY (ProjectId, SessionId, Timestamp)`                                                         | Session first in the key, so playback reads one range. ClickStack uses `(ServiceName, TimestampTime, ...)` and relies on a text index for the session id. Add a `bd_replay_sessions` MV (`AggregatingMergeTree ORDER BY (ProjectId, toDate(Start), SessionId)`) for the session list. Short TTL. |

### 4.3 Tail sampling (`tail_sampling` processor, beta for traces)

Source: https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/v0.165.0/processor/tailsamplingprocessor/README.md

```yaml
processors:
  tail_sampling:
    decision_wait: 10s
    num_traces: 100000
    expected_new_traces_per_sec: 1000
    decision_cache: { sampled_cache_size: 500000, non_sampled_cache_size: 500000 }
    policies:
      - name: errors
        type: status_code
        status_code: { status_codes: [ERROR] }
      - name: slow
        type: latency
        latency: { threshold_ms: 2000 }
      - name: replay-linked
        type: ottl_condition
        ottl_condition:
          error_mode: ignore
          span:
            - 'span.attributes["session.id"] != nil and resource.attributes["benchdog.replay"] == "true"'
      - name: rest-10pct
        type: probabilistic
        probabilistic: { sampling_percentage: 10 }
```

Facts and constraints:

- Top-level policies are OR'ed: a trace is kept if any policy samples it. `probabilistic` hashes the trace ID with FNV-1a and `hash_salt`. Use the same `hash_salt` on every instance. `sample_on_first_match` stops at the first match.
- "Replay-linked" cannot be a join. The collector cannot see the replay table, so the SDK must stamp an attribute on spans (for example `session.id` plus a replay flag). The policy then reads that attribute.
- All spans of one trace must reach the same collector. With more than one collector, put a `loadbalancing` exporter (`routing_key: traceID`) in a first tier.
- Compute RED metrics with the `spanmetrics` connector before `tail_sampling`. Otherwise the counts are biased. Also write the sample weight (a `SampleRate` attribute, as ClickStack does) for kept probabilistic traces.
- Late spans after the decision use the `decision_cache`. Make it much larger than `num_traces`.

### 4.4 Redaction and OTTL masking

**`redaction` processor** (https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/v0.165.0/processor/redactionprocessor/README.md; stability beta for traces, alpha for logs and metrics):

- **Warning:** `allowed_keys` fails closed. If it is empty and `allow_all_keys` is false, the processor removes **all** attributes. For a denylist, set `allow_all_keys: true`.
- Options: `allow_all_keys`, `allowed_keys`, `ignored_keys`, `ignored_key_patterns`, `blocked_key_patterns` (mask values of keys that match), `blocked_values` (regex list; masks matches in values), `allowed_values` (wins over `blocked_values`), `redact_all_types`, `hash_function`, `hmac_key`, `masking_string` (default `****`; not with `hash_function`), `summary` (`debug`/`info`/`silent`), `url_sanitizer`.
- `hash_function` values: `md5`, `sha1`, `sha3` (SHA3-256), `hmac-sha256`, `hmac-sha512`. `md5` and `sha1` are rejected in FIPS mode. The README recommends HMAC for low-entropy data such as IP addresses, with `hmac_key: ${env:...}`.
- Scope (processor.go v0.165.0): resource, scope, span, span-event, log-record and datapoint attributes. It also scans the log **body**: map and slice bodies key by key, and string bodies against `blocked_values`.
- Use `summary: silent` in production. The `debug` level writes the redacted key names into the record.

```yaml
processors:
  redaction/pii:
    allow_all_keys: true
    blocked_key_patterns:
      ['.*password.*', '.*token.*', '.*secret.*', '.*authorization.*', '.*api_key.*']
    blocked_values:
      - "[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}" # email
      - '4[0-9]{12}(?:[0-9]{3})?' # Visa
    hash_function: hmac-sha256
    hmac_key: ${env:BENCHDOG_REDACTION_HMAC_KEY}
    summary: silent
```

**`transform` processor / OTTL** (https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/v0.165.0/pkg/ottl/ottlfuncs/README.md):

- Hash converters: `SHA1`, `SHA256`, `SHA512`, `MD5`, `FNV`, `Murmur3Hash`, `Murmur3Hash128`, `XXH3`, `XXH128`. **OTTL has no HMAC function.**
- An unkeyed `SHA256(user email)` is open to a dictionary attack. For identifiers, use the redaction processor's `hmac-sha256`. Alternatively, let the SDK or the Benchdog API make the HMAC before export.
- Key denylist: `delete_key(map, key)`, `delete_matching_keys(map, regex)`, `keep_keys`, `keep_matching_keys`.
- Regex masking: `replace_pattern(target, regex, replacement, Optional[function], Optional[format])`, `replace_all_patterns(map, "key"|"value", regex, replacement, Optional[function], ...)`, `replace_match`. The optional `function` argument can be a hash converter, so OTTL can hash only the matched part (for example `replace_pattern(log.body, "(\\d{3}-\\d{2}-\\d{4})", "$$1", SHA256, "ssn:%s")`; this is the same form as the README example `replace_pattern(metric.name, "^kube_([0-9A-Za-z]+_)", "$$1.", SHA256, "k8s.%s")`).

Suggested order: `memory_limiter` → `transform` (normalize, delete known keys, set `SampleRate`) → `redaction/pii` → `tail_sampling` (traces only) → exporter `sending_queue.batch`. Put `spanmetrics` on a branch before `tail_sampling`.

## 5. Open points

- ProjectId as a resource attribute is an assumption. Confirm the Benchdog tenant model.
- The exporter cannot set per-table TTL. Own DDL solves this.
- 26.8 LTS has a new patch almost every day. Re-pin to the newest patch that is at least 2 weeks old on the day you start.
