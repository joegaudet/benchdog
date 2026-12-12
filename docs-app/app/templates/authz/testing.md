# Testing with Authz

## Contracts

Each adapter passes a shared contract from `@benchdog-ts/authz-tests`:

- `engineVectors`: the decide and plan vectors, for an engine.
- `authzHostContract`: 401, 403 and the body, for a host (Node, Rails and the Python hosts).
- `authzStoreContract` and `filterContract`: for a store and a filter.

## Harnesses

The Ember components have harnesses (`@harnessed-ts/core`), so the tests read the same in QUnit,
Playwright and Jig.

```ts
import { ember } from '@harnessed-ts/ember'
import { MemberList } from '@benchdog-ts/ember/authz/member-list'
import { MemberListHarness } from '@benchdog-ts/ember/authz/harnesses'

test('changes a role', async function () {
  await render(<template><MemberList @client={{client}} @tenant="acme" @reason="Test" /></template>)
  const list = new MemberListHarness(ember())
  await list.setRole('u1', 'accountant')
  await list.roleOf('u1').should.equal('accountant')
})
```

The dashboard tests use the harnesses of the Access pages (`RolesPage`, `GrantsPage`,
`UsersPage`, `ExplainPage`) in the same way.

## The engine services

`scripts/authz-services.sh` starts OPA, Cerbos, OpenFGA and an OIDC server in Docker. Then
`pnpm test:authz-services` runs the engine adapters against them.
