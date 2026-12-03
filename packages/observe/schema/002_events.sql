-- Benchdog Observe schema 002: rejected events, and the Observe config with its audit log.
-- `{db}` is the database name. Each statement is idempotent.

-- Events that fail the events file. The Collector sets the log attribute benchdog.reject and a
-- third exporter writes them here, so the table has the otel_logs column set.
CREATE TABLE IF NOT EXISTS {db}.bd_event_rejects (
    Timestamp DateTime64(9) CODEC(Delta(8), ZSTD(3)),
    TraceId String CODEC(ZSTD(3)),
    SpanId String CODEC(ZSTD(3)),
    TraceFlags UInt8,
    SeverityText LowCardinality(String) CODEC(ZSTD(3)),
    SeverityNumber UInt8,
    ServiceName LowCardinality(String) CODEC(ZSTD(3)),
    Body String CODEC(ZSTD(3)),
    ResourceSchemaUrl LowCardinality(String) CODEC(ZSTD(3)),
    ResourceAttributes Map(LowCardinality(String), String) CODEC(ZSTD(3)),
    ScopeSchemaUrl LowCardinality(String) CODEC(ZSTD(3)),
    ScopeName String CODEC(ZSTD(3)),
    ScopeVersion LowCardinality(String) CODEC(ZSTD(3)),
    ScopeAttributes Map(LowCardinality(String), String) CODEC(ZSTD(3)),
    LogAttributes Map(LowCardinality(String), String) CODEC(ZSTD(3)),
    EventName String CODEC(ZSTD(3)),
    Environment LowCardinality(String) MATERIALIZED ResourceAttributes['deployment.environment.name'],
    Reason LowCardinality(String) MATERIALIZED LogAttributes['benchdog.reject']
) ENGINE = MergeTree
PARTITION BY toYYYYMM(Timestamp)
ORDER BY (Environment, EventName, Reason, Timestamp)
TTL toDateTime(Timestamp) + toIntervalDay(30)
SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1;

-- The Observe config of each environment: one row for each kind (rules, events). The highest
-- Version wins. Read it with FINAL.
CREATE TABLE IF NOT EXISTS {db}.bd_config (
    Environment String,
    Kind LowCardinality(String),
    Value String,
    Version UInt64
) ENGINE = ReplacingMergeTree(Version)
ORDER BY (Environment, Kind);

-- The append-only audit log of the Observe config. No TTL.
CREATE TABLE IF NOT EXISTS {db}.bd_config_audit (
    Environment String,
    Seq UInt64,
    Entry String
) ENGINE = MergeTree
ORDER BY (Environment, Seq);
