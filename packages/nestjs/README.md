# @benchdog-ts/nestjs

Benchdog for NestJS: mount the admin API on a Nest app.

```ts
const app = await NestFactory.create<NestExpressApplication>(AppModule)
useBenchdog(app, '/benchdog/api', { store, environments, authenticate, roleFor })
```

It passes the same HTTP contract as every other Benchdog host. See the [guide](https://joegaudet.com/benchdog/guide/).
