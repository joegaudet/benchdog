-- Benchdog Observe schema 007: the code of each span and log record, for the Code page (FR-18
-- and DEC-7 of the code links PRD). `{db}` is the database name. Each statement is idempotent.

-- The code origin of a span (OBSERVE.md section 11.1): the new OTel names first, then the old
-- names code.filepath, code.lineno and code.function. A span with no code has '' and 0. The
-- columns are MATERIALIZED, so the Collector exporter does not write them, and old parts
-- compute them on merge (no backfill).
ALTER TABLE {db}.otel_traces
    ADD COLUMN IF NOT EXISTS CodeFile String MATERIALIZED
        if(mapContains(SpanAttributes, 'code.file.path'), SpanAttributes['code.file.path'], SpanAttributes['code.filepath'])
        CODEC(ZSTD(3)),
    ADD COLUMN IF NOT EXISTS CodeLine UInt32 MATERIALIZED
        toUInt32OrZero(if(mapContains(SpanAttributes, 'code.line.number'), SpanAttributes['code.line.number'], SpanAttributes['code.lineno'])),
    ADD COLUMN IF NOT EXISTS CodeFunction String MATERIALIZED
        if(mapContains(SpanAttributes, 'code.function.name'), SpanAttributes['code.function.name'], SpanAttributes['code.function'])
        CODEC(ZSTD(3));

-- The code of a log record: its code origin as for a span. An exception record of an SDK that
-- sets no code file has the first frame with inApp true of its benchdog.frames (section 11.3).
ALTER TABLE {db}.otel_logs
    ADD COLUMN IF NOT EXISTS CodeFile String MATERIALIZED
        if(
            if(mapContains(LogAttributes, 'code.file.path'), LogAttributes['code.file.path'], LogAttributes['code.filepath']) != '',
            if(mapContains(LogAttributes, 'code.file.path'), LogAttributes['code.file.path'], LogAttributes['code.filepath']),
            JSONExtractString(arrayFirst(f -> JSONExtractBool(f, 'inApp') AND JSONExtractString(f, 'file') != '', JSONExtractArrayRaw(LogAttributes['benchdog.frames'])), 'file')
        )
        CODEC(ZSTD(3)),
    ADD COLUMN IF NOT EXISTS CodeLine UInt32 MATERIALIZED
        if(
            if(mapContains(LogAttributes, 'code.file.path'), LogAttributes['code.file.path'], LogAttributes['code.filepath']) != '',
            toUInt32OrZero(if(mapContains(LogAttributes, 'code.line.number'), LogAttributes['code.line.number'], LogAttributes['code.lineno'])),
            toUInt32(JSONExtractUInt(arrayFirst(f -> JSONExtractBool(f, 'inApp') AND JSONExtractString(f, 'file') != '', JSONExtractArrayRaw(LogAttributes['benchdog.frames'])), 'line'))
        ),
    ADD COLUMN IF NOT EXISTS CodeFunction String MATERIALIZED
        if(
            if(mapContains(LogAttributes, 'code.file.path'), LogAttributes['code.file.path'], LogAttributes['code.filepath']) != '',
            if(mapContains(LogAttributes, 'code.function.name'), LogAttributes['code.function.name'], LogAttributes['code.function']),
            JSONExtractString(arrayFirst(f -> JSONExtractBool(f, 'inApp') AND JSONExtractString(f, 'file') != '', JSONExtractArrayRaw(LogAttributes['benchdog.frames'])), 'function')
        )
        CODEC(ZSTD(3));

-- The Code page reads one file: the skip indexes find its granules. The bloom filter serves the
-- same file. A path of a deploy matches the file as its end (endsWith), and a bloom filter of
-- whole values cannot skip a granule for that: the n-gram index can. With 50 million spans, it
-- takes the suffix query from 400 ms to 90 ms, for 5 MB of index (the load test of NFR-5).
ALTER TABLE {db}.otel_traces
    ADD INDEX IF NOT EXISTS idx_code_file CodeFile TYPE bloom_filter(0.01) GRANULARITY 1;
ALTER TABLE {db}.otel_logs
    ADD INDEX IF NOT EXISTS idx_code_file CodeFile TYPE bloom_filter(0.01) GRANULARITY 1;
ALTER TABLE {db}.otel_traces
    ADD INDEX IF NOT EXISTS idx_code_file_suffix CodeFile TYPE ngrambf_v1(4, 8192, 3, 0) GRANULARITY 1;
ALTER TABLE {db}.otel_logs
    ADD INDEX IF NOT EXISTS idx_code_file_suffix CodeFile TYPE ngrambf_v1(4, 8192, 3, 0) GRANULARITY 1;
