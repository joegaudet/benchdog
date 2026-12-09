---
'@benchdog-ts/cli': minor
---

Add `benchdog deploy railway`: it prints a Railyard spec for ClickHouse and the OTel Collector on
Railway. Add `benchdog migrate --url`: it applies the Observe schema and the retention over the
ClickHouse HTTP interface, or prints them with `--sql` for `clickhouse-client` in a private network.
ClickHouse is private by default (`--public-clickhouse` adds a public domain), and `--repo` sets
the repository of the Collector. The guide has a new page, "Deploy on Railway".
