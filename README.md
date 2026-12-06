# Benchdog

<img src="docs/site/logo.svg" width="64" height="64" alt="" align="right" />

Feature flags for Ember, Rails, Django and Node. Benchdog has Flipper-style gates (boolean,
actors, groups, percentage of actors, percentage of time, expressions), variants and JSON values,
segments, environments, scheduled changes, approvals, an audit log and a control dashboard.
The dashboard knows the groups of your app, and it finds actors by name through a lookup
function that your host gives (the `audience` option of `@benchdog-ts/admin-api`).

A bench dog is a peg that you raise or drop into a hole in the workbench. When it is up, it holds
the work. When it is down, the bench is clear.

**Status:** the TypeScript packages are on npm as `@benchdog-ts/*`. The gems (`benchdog`,
`benchdog-rails`, `benchdog-flipper`) are on RubyGems, and the Python packages (`benchdog`,
`benchdog-django`) are on PyPI. The plan and the specification are in the
[knowledge base](https://joegaudet.com/benchdog/docs/index.html). Benchdog is part of
[Ember Workbench](https://joegaudet.com/ember-workbench/).

**Website:** [joegaudet.com/benchdog](https://joegaudet.com/benchdog/)

## Layout

| Path              | What it holds                                                    |
| ----------------- | ---------------------------------------------------------------- |
| `spec/`           | The JSON schemas and the shared test vectors.                    |
| `docs/prd/`       | The plan and the specification, as skillsaw pages.               |
| `packages/`       | The TypeScript packages (`@benchdog-ts/*`), in a pnpm workspace. |
| `ruby/benchdog`   | The Ruby gem.                                                    |
| `python/benchdog` | The Python package.                                              |
| `docs/site`       | The landing page.                                                |

## With or without Veneer

Veneer is a downstream distribution of Ember. It is optional. Benchdog does not depend on
Veneer, and it works the same in a stock Ember app. [Veneer](https://joegaudet.com/veneer/) is
not released yet, so no Veneer package is on npm, RubyGems or PyPI.

### Flags as props of the host

Without Veneer (stock Ember), Rails writes the payload into the page. The `benchdog` service
reads it with `readPayload()`. With no payload in the page (in Django, for example), the client
fetches `GET /benchdog/api/client`.

```erb
<%# app/views/layouts/application.html.erb %>
<%= benchdog_payload_tag %>
```

With Veneer, the host evaluates the flags for the actor and sends them as a prop:

```ruby
# Rails: a controller that includes Benchdog::Rails::Controller and Veneer::Rendering
def show
  actor = benchdog_actor
  flags = Benchdog.client_payload(benchdog.snapshot, actor ? { "actor" => actor } : {},
                                  groups: Benchdog::Rails.config.groups.to_h)
  render_veneer(props: { benchdog: flags })
end
```

```python
# Django: a view after BenchdogMiddleware
import veneer_django
from benchdog import client_payload
from benchdog_django.middleware import BenchdogRequest


def checkout(request: BenchdogRequest):
    actor = request.benchdog_actor
    context = {"actor": actor} if actor else {}
    flags = client_payload(request.benchdog.snapshot, context, groups=request.benchdog.groups)
    return veneer_django.render(request, {"benchdog": flags})
```

The application route gives the prop to the `benchdog` service:

```ts
// app/routes/application.ts
import type { ClientPayload } from '@benchdog-ts/client'
import type { BenchdogService } from '@benchdog-ts/ember'
import type { VeneerService } from '@veneer-ts/ember'

export default class ApplicationRoute extends Route {
  @service declare benchdog: BenchdogService
  @service declare veneer: VeneerService

  beforeModel() {
    const payload = this.veneer.take<ClientPayload>('benchdog')
    if (payload) this.benchdog.configure({ payload, live: !this.veneer.isServer })
  }
}
```

The server render and the first render in the browser read the same flags, and the client does
not fetch them. `configure` replaces the client, so give it your other `ENV.benchdog` options
too. The server render of Benchdog is not tested yet. Send the prop on each server render:
without it, the client fetches a relative URL, and Node cannot fetch one. `live: true` uses
`EventSource`, so keep it off on the server.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

MIT. See [LICENSE](LICENSE).
