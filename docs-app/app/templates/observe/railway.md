# Deploy on Railway

You can run ClickHouse and the Collector on [Railway](https://railway.com). Benchdog writes a
spec for [Railyard](https://github.com/joegaudet/railyard), and Railyard makes the services.

## Write the spec

Make a Railway project. Copy its project id and its environment id from the project settings.

```bash
curl -H "authorization: Bearer $TOKEN" \
  https://app.example.com/benchdog/api/observe/config?environment=production > config.json
npx benchdog deploy railway --project <project-id> --environment <environment-id> \
  --config config.json --cors https://shop.example --domain otel.shop.example > railway.json
```

`deploy railway` takes the flags of `collector-config`. `--domain` is optional. It adds a custom
domain to the Collector.

The spec has the ClickHouse password. Do not commit `railway.json`. The password is
`$CLICKHOUSE_PASSWORD`. If it is not set, the command makes a random password. Set
`CLICKHOUSE_PASSWORD` when you write the spec again, or the password changes.

## Deploy the spec

```bash
RAILWAY_API_TOKEN=<token> npx railyard deploy railway.json
```

A second run with the same spec changes nothing. Run it again after a change of your rules.

The spec has two services:

| Service      | Source                                                     | Public domain   |
| ------------ | ---------------------------------------------------------- | --------------- |
| `clickhouse` | The `clickhouse/clickhouse-server` image of docker compose | HTTP, port 8123 |
| `collector`  | `collector/railway.Dockerfile` in the Benchdog repository  | OTLP/HTTP, 4318 |

- ClickHouse keeps its data on a volume at `/var/lib/clickhouse`.
- The Collector sends to ClickHouse on the private network, `tcp://clickhouse.railway.internal:9000`.
- The Collector gets the ClickHouse user and password from reference variables
  (`${{clickhouse.CLICKHOUSE_PASSWORD}}`).

Railway cannot mount a config file. Thus the Collector reads its config from the variable
`BENCHDOG_COLLECTOR_CONFIG`. The Dockerfile starts it with `--config=env:BENCHDOG_COLLECTOR_CONFIG`.
Railway builds the Dockerfile from the `main` branch of the Benchdog repository.

The ClickHouse HTTP interface has a public domain. `migrate` and the admin API need it when
they are not on Railway. The password is the only guard, so keep it long and secret.

## Apply the schema

Use the public domain of the `clickhouse` service.

```bash
npx benchdog migrate --url https://benchdog:$CLICKHOUSE_PASSWORD@clickhouse-production.up.railway.app
```

Each statement is idempotent. Run it again after each Benchdog upgrade. The flags
`--traces-days`, `--logs-days`, `--events-days`, `--rejects-days` and `--replays-days` set the
retention.

## Configure your app

Set two variables on the host app:

| Variable                      | Value                                             |
| ----------------------------- | ------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `https://otel.shop.example`, the Collector domain |
| `CLICKHOUSE_URL`              | `https://benchdog:<password>@<clickhouse domain>` |

The Benchdog SDKs do not read `OTEL_EXPORTER_OTLP_ENDPOINT` themselves. Give it to the `endpoint`
option:

```ts
startBenchdogOtel({
  service: 'shop-api',
  environment: 'production',
  endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
  rules,
})
```

In Ruby and Python, give it to the `endpoint` option of `Benchdog::Otel.configure` and of
`benchdog_otel.configure`. The browser (`createRum`) uses the same Collector URL. Add the origin of the
page to `--cors`.

Give `CLICKHOUSE_URL` to `ClickHouseObserveStore` (see [Self-host](/observe/self-host.md)).
