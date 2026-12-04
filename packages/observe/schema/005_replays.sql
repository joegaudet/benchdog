-- Benchdog Observe schema 005: the session replays. `{db}` is the database name. Each statement
-- is idempotent.

-- The chunks of each replay: log records with the event name benchdog.replay, and a JSON array
-- of rrweb events in the body. A fourth exporter writes them here, so the table has the
-- otel_logs column set. The SDK masks the text and the inputs before a chunk leaves the page
-- (OBSERVE.md section 5).
CREATE TABLE IF NOT EXISTS {db}.bd_replays (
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
    ReplayId String MATERIALIZED LogAttributes['benchdog.replay.id'],
    Seq UInt32 MATERIALIZED toUInt32OrZero(LogAttributes['benchdog.replay.seq'])
) ENGINE = MergeTree
PARTITION BY toYYYYMM(Timestamp)
ORDER BY (Environment, ReplayId, Seq, Timestamp)
TTL toDateTime(Timestamp) + toIntervalDay(30)
SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1;
