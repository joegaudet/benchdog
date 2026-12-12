---
'@benchdog-ts/observe': minor
---

The log search of `ClickHouseObserveStore` uses a text index on the log body. Schema 008
replaces the token bloom filter `idx_lower_body` with `idx_body_text`, a text index on
`lowerUTF8(Body)`. Each run of 4 or more letters and digits of the search text becomes a filter
that the index serves. With 5 million log records, a search for a rare word reads 49,152 rows in
9 ms. Before, it read all the rows in 91 ms. The search matches `lowerUTF8(Body)` with
`lowerUTF8(q)`, as the memory store does. Thus it also finds a letter with a lower case of
another length, for example the Kelvin sign. The text index needs ClickHouse 26.2 or later. The
parts on disk get the index when they merge. To index them now, run
`ALTER TABLE benchdog.otel_logs MATERIALIZE INDEX idx_body_text` one time.
