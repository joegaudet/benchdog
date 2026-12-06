# Introduction

Benchdog is a feature flag system for Ember, Rails, Django and Node. You turn a feature on for one
actor, a group or a percentage of users. Each change goes in an audit log. One dashboard controls
all the flags.

This guide covers the TypeScript packages, the Ember addon, the Rails engine, the Django app and
the FastAPI host. It also covers the Flipper backend and the dashboard. All of them follow the same spec. The TypeScript
packages are on npm, the gems are on RubyGems and the Python packages are on PyPI. The versions are
below 1.0, so an API can change before 1.0.

## How it works

1. **The store** keeps the flags of each environment in your own database, with
   [Prisma](/servers/prisma.md). [Redis](/servers/redis.md) shares them between processes.
2. **The client** keeps a snapshot of one environment in memory and
   [evaluates](/concepts/evaluation.md) each flag from it. Evaluation does no I/O.
3. **The admin API** reads and writes the flags. It runs on [Express](/servers/express.md) and
   the other server hosts, on [Rails](/servers/rails.md), on [Django](/servers/django.md) and on
   [FastAPI](/servers/fastapi.md). The [dashboard](/operations/dashboard.md) uses only this API.
4. **The front ends** get the values that the server evaluated:
   [Ember](/front-ends/ember.md), [React](/front-ends/react.md), [Vue](/front-ends/vue.md) and
   [Svelte](/front-ends/svelte.md).

## The packages

| Package                                                  | What it does                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------- |
| [`@benchdog-ts/core`](/concepts/evaluation.md)           | The flag types, the evaluator, the client and the memory store      |
| [`@benchdog-ts/express`](/servers/express.md)            | The admin API for Express                                           |
| [`@benchdog-ts/hono`](/servers/hono.md)                  | The admin API for Hono                                              |
| [`@benchdog-ts/fastify`](/servers/fastify.md)            | The admin API as a Fastify plugin                                   |
| [`@benchdog-ts/next`](/servers/next.md)                  | Route handlers for Next.js                                          |
| [`@benchdog-ts/remix`](/servers/remix.md)                | A loader and an action for Remix and React Router                   |
| [`@benchdog-ts/nestjs`](/servers/nestjs.md)              | The admin API on a NestJS app                                       |
| [`@benchdog-ts/prisma`](/servers/prisma.md)              | The store on PostgreSQL, MySQL or SQLite                            |
| [`@benchdog-ts/redis`](/servers/redis.md)                | A cache in front of the store, and a change feed on pub/sub         |
| [`@benchdog-ts/client`](/front-ends/browser-client.md)   | The browser client                                                  |
| [`@benchdog-ts/ember`](/front-ends/ember.md)             | The Ember service, helpers, components and test support             |
| [`@benchdog-ts/react`](/front-ends/react.md)             | A provider and hooks for React                                      |
| [`@benchdog-ts/vue`](/front-ends/vue.md)                 | A plugin and composables for Vue                                    |
| [`@benchdog-ts/svelte`](/front-ends/svelte.md)           | Stores for Svelte                                                   |
| [`@benchdog-ts/openfeature`](/front-ends/openfeature.md) | OpenFeature providers for the server and the browser                |
| [`@benchdog-ts/dashboard`](/operations/dashboard.md)     | The built dashboard                                                 |
| [`@benchdog-ts/cli`](/operations/lifecycle.md#the-cli)   | The `benchdog` command: flag references in code, audit verification |
| [`benchdog`](/servers/rails.md#without-rails) (Ruby)     | The Ruby core: the evaluator, the client and the Rack admin API     |
| [`benchdog-rails`](/servers/rails.md) (Ruby)             | The Rails engine, the ActiveRecord store, the concern and helpers   |
| [`benchdog-flipper`](/more/from-flipper.md) (Ruby)       | The Flipper store, the importer and the Flipper HTTP API            |
| [`benchdog`](/servers/django.md#without-django) (Python) | The Python core: the evaluator, the client and the admin API        |
| [`benchdog-django`](/servers/django.md) (Python)         | The Django app: the ORM store, the API, middleware and template tag |
| [`benchdog-fastapi`](/servers/fastapi.md) (Python)       | The FastAPI host: the SQLAlchemy store, the API and dependencies    |

Start with the [installation](/getting-started/installation.md).
