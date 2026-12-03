# Benchdog Observe: self-host

```bash
docker compose -f collector/docker-compose.yml up -d --wait
```

- `clickhouse`: ClickHouse 26.8 LTS. The user and the password are `benchdog`. Change them with
  `CLICKHOUSE_USER` and `CLICKHOUSE_PASSWORD`.
- `schema`: applies `packages/observe/schema/*.sql` to the database `benchdog`, then stops. Each
  statement is idempotent.
- `collector`: the OTel Collector (contrib 0.165.0) with `otelcol.yaml`. OTLP gRPC on 4317,
  OTLP HTTP on 4318.

`otelcol.yaml` has no redaction rules. To add your rules, write the config again and restart the
Collector:

```bash
curl -s http://localhost:3000/benchdog/api/client > payload.json   # has the rules field
npx benchdog collector-config --rules payload.json > collector/otelcol.yaml
docker compose -f collector/docker-compose.yml restart collector
```

The Collector applies the rules again, after the SDKs. It can redact more than an SDK, but not
less. A hash rule needs a salt of 32 bytes or more, because the Collector `hmac-sha256` needs it.

Retention: traces and logs 14 days, analytics events 13 months. To change it, call
`migrate(client, { tracesDays, logsDays, eventsDays })` from `@benchdog-ts/observe`.
Back up the `clickhouse-data` volume.
