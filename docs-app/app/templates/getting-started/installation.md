# Installation

Benchdog needs Node 22.12 or later. The core also runs in browsers and edge runtimes.

## A Node app

```bash
pnpm add @benchdog-ts/core @benchdog-ts/prisma @benchdog-ts/express @benchdog-ts/dashboard
```

Use the package of your server in place of `@benchdog-ts/express`: `hono`, `fastify`, `next`,
`remix` or `nestjs`.

## A Rails app

```ruby
# Gemfile
gem "benchdog-rails"
gem "benchdog-flipper" # only for Flipper
```

The gems need Ruby 3.3 and Rails 7.1 or later. See [Rails](/servers/rails.md) and
[From Flipper](/more/from-flipper.md).

## A Django app

```bash
pip install benchdog-django
```

The Python packages need Python 3.11 or later. See [Django](/servers/django.md).

## A FastAPI app

```bash
pip install "benchdog-fastapi[sqlalchemy]"
```

See [FastAPI](/servers/fastapi.md).

## More than one process

```bash
pnpm add @benchdog-ts/redis ioredis
```

## A front end

```bash
pnpm add @benchdog-ts/ember        # an Ember app
pnpm add @benchdog-ts/client       # any other browser app
pnpm add @benchdog-ts/react        # or vue, svelte, openfeature
```

## A first flag

Declare the flags. Give a store to a client. Then ask the client:

```ts
import { createBenchdog, defineFlags } from '@benchdog-ts/core'
import { PrismaStore } from '@benchdog-ts/prisma'

const flags = defineFlags({ 'new-checkout': { type: 'boolean' } })
const store = new PrismaStore(prisma)

const flagsClient = createBenchdog({ store, environment: 'production', flags })
await flagsClient.ready()
flagsClient.enabled('new-checkout', { id: `user:${user.id}` })
```

Next, read about [flags](/concepts/flags.md). Then mount the admin API on
[your server](/servers/express.md).
