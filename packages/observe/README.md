# @benchdog-ts/observe

The ingest base of Benchdog Observe: the ClickHouse schema and store, a memory store, and the
config of the OTel Collector.

```ts
import { createAdminApi } from '@benchdog-ts/admin-api'
import { ClickHouseObserveStore } from '@benchdog-ts/observe'

const api = createAdminApi({
  // ...the flag options
  observe: new ClickHouseObserveStore({ url: 'http://benchdog:benchdog@localhost:8123' }),
})
```

- All data comes in as OTLP, through the OTel Collector. The Collector writes ClickHouse with the
  stock ClickHouse exporter and `create_schema: false`. The schema is in `schema/`.
- The environment of a record is its resource attribute `deployment.environment.name`.
- A log record with an event name is an analytics event. It goes to the table `bd_events`.
- `collectorConfig()` and `collectorYaml()` write the Collector config. It applies the Observe
  redaction rules again, after the SDKs. `benchdog collector-config` prints it.
- `migrate(client, retention)` makes the tables and sets the TTL of each data type.
- `MemoryObserveStore` takes OTLP JSON, for tests and demos.

To run ClickHouse and the Collector: `docker compose -f collector/docker-compose.yml up -d`.
