-- Benchdog Observe schema 006: the summary columns of the replays. `{db}` is the database name.
-- Each statement is idempotent.

-- The SDK puts the counts of a chunk in its attributes (OBSERVE.md section 8.2). These columns
-- copy them out of the map, so the replay list filters and sums them with no read of the Body
-- or of LogAttributes. A chunk of an older SDK has no such attributes: its columns are 0 and
-- empty. The columns are MATERIALIZED, so the Collector exporter does not write them.
ALTER TABLE {db}.bd_replays
    ADD COLUMN IF NOT EXISTS SessionId String MATERIALIZED LogAttributes['session.id'] CODEC(ZSTD(3)),
    ADD COLUMN IF NOT EXISTS UserId String MATERIALIZED LogAttributes['user.id'] CODEC(ZSTD(3)),
    ADD COLUMN IF NOT EXISTS AnonymousId String MATERIALIZED LogAttributes['benchdog.anonymous_id'] CODEC(ZSTD(3)),
    ADD COLUMN IF NOT EXISTS Release LowCardinality(String) MATERIALIZED ResourceAttributes['service.version'],
    ADD COLUMN IF NOT EXISTS PageLoad UInt16 MATERIALIZED toUInt16OrZero(LogAttributes['benchdog.replay.page']),
    ADD COLUMN IF NOT EXISTS EntryUrl String MATERIALIZED LogAttributes['benchdog.replay.url'] CODEC(ZSTD(3)),
    ADD COLUMN IF NOT EXISTS UserAgent String MATERIALIZED LogAttributes['user_agent.original'] CODEC(ZSTD(3)),
    ADD COLUMN IF NOT EXISTS ActiveMs UInt32 MATERIALIZED toUInt32OrZero(LogAttributes['benchdog.replay.active_ms']),
    ADD COLUMN IF NOT EXISTS Errors UInt16 MATERIALIZED toUInt16OrZero(LogAttributes['benchdog.replay.errors']),
    ADD COLUMN IF NOT EXISTS FailedRequests UInt16 MATERIALIZED toUInt16OrZero(LogAttributes['benchdog.replay.failed_requests']),
    ADD COLUMN IF NOT EXISTS RageClicks UInt16 MATERIALIZED toUInt16OrZero(LogAttributes['benchdog.replay.rage_clicks']),
    ADD COLUMN IF NOT EXISTS DeadClicks UInt16 MATERIALIZED toUInt16OrZero(LogAttributes['benchdog.replay.dead_clicks']),
    ADD COLUMN IF NOT EXISTS ConsoleErrors UInt16 MATERIALIZED toUInt16OrZero(LogAttributes['benchdog.replay.console_errors']),
    ADD COLUMN IF NOT EXISTS Bytes UInt32 MATERIALIZED toUInt32OrZero(LogAttributes['benchdog.replay.bytes']);

-- The page loads of a session, for the previous and next buttons of the replay page.
ALTER TABLE {db}.bd_replays
    ADD INDEX IF NOT EXISTS idx_session SessionId TYPE bloom_filter(0.01) GRANULARITY 1;
