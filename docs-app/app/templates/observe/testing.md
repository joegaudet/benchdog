# Testing

Test Observe code with the stores in memory and with harnesses. The checks are
`@harnessed-ts/should`, as in [Testing](../operations/testing.md).

## A store in memory

`MemoryObserveStore` takes OTLP JSON as the Collector does, and answers the same queries as the
ClickHouse store. Put a harness on it, so the test reads plain data:

```ts
import '@harnessed-ts/should/register'
import { ComponentHarness } from '@harnessed-ts/core'
import { MemoryObserveStore } from '@benchdog-ts/observe'

class IssuesHarness extends ComponentHarness {
  store = new MemoryObserveStore()

  /** Each issue as `<type> <message> <count>`. */
  async issues(environment: string, from: string, to: string): Promise<string[]> {
    const issues = await this.store.issues(environment, { from, to })
    return issues.map(i => `${i.type} ${i.message} ${i.count}`)
  }
}

it('groups the errors of the checkout into one issue', async () => {
  const h = new IssuesHarness({ driver: 'none' })
  h.store.ingestLogs(otlpErrorsFromYourApp)
  await h.issues('production', from, to).should.eql(['TypeError No user 2'])
})
```

## The RUM

`createRum` takes a `transport`. Keep the OTLP bodies in the harness, and check the spans or
the logs:

```ts
class RumHarness extends ComponentHarness {
  sent: string[] = []
  rum = createRum({
    endpoint: 'http://collector.test',
    service: 'shop-web',
    environment: 'test',
    transport: (path, body) => void this.sent.push(`${path} ${body}`),
    flushIntervalMs: 0,
  })

  async paths(): Promise<string[]> {
    this.rum.flush()
    return this.sent.map(s => s.split(' ')[0]!)
  }
}
```

## Backends

`startBenchdogOtel` takes `spanExporter` and `logExporter`. Give it the in-memory exporters of
the OTel SDK and `batch: false`, and check the spans of one request in a harness. The Ruby gem
takes `exporter:`, and the Python wheel takes `exporter=` and `install=False`.
