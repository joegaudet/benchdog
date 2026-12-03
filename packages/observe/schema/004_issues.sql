-- Benchdog Observe schema 004: the source maps of each release. `{db}` is the database name.
-- Each statement is idempotent. The issues come from otel_logs (the error records with the
-- attribute benchdog.fingerprint), and their states are in bd_config.

-- One source map for each release and file (`benchdog sourcemaps upload`). The last upload
-- wins. Read it with FINAL. No TTL: a release can run for a long time.
CREATE TABLE IF NOT EXISTS {db}.bd_sourcemaps (
    Environment LowCardinality(String),
    Release String,
    File String,
    Map String CODEC(ZSTD(3)),
    UploadedAt DateTime64(3)
) ENGINE = ReplacingMergeTree(UploadedAt)
ORDER BY (Environment, Release, File);
