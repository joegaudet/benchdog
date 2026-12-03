-- Benchdog Observe schema 003: the consent log and the aliases. `{db}` is the database name.
-- Each statement is idempotent. No TTL: a GDPR or CCPA request deletes the rows of a person.

-- Each consent choice (OBSERVE.md section 3). Append-only. It does not go through the Collector,
-- so no redaction or sampling applies.
CREATE TABLE IF NOT EXISTS {db}.bd_consent_log (
    Environment LowCardinality(String),
    At DateTime64(3),
    Subject String,
    Actor String,
    AnonymousId String,
    Choice String,
    Gpc Bool,
    Version String
) ENGINE = MergeTree
ORDER BY (Environment, Subject, At);

-- identify(): an anonymous id is an actor.
CREATE TABLE IF NOT EXISTS {db}.bd_aliases (
    Environment LowCardinality(String),
    At DateTime64(3),
    AnonymousId String,
    Actor String
) ENGINE = ReplacingMergeTree(At)
ORDER BY (Environment, AnonymousId, Actor);
