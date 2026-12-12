# Groups and actors

The `audience` option of `createAdminApi` tells the dashboard which groups and actor types exist. It
also gives the dashboard a way to find an actor by name. The option does not change how Benchdog
evaluates a flag.

With the option, the flag page shows a name lookup for actors. It also lists the known groups with
their meaning. A panel on the page says in plain words who gets the flag. An _Audience_ page lists
the groups, the actor lists and the actor types. The groups and the actor types are read-only there.

A group is still a function that your app registers in code, in `groups`. The `audience.groups`
list only gives each group a description for the dashboard. A group name that only a flag uses
still shows in the dashboard, marked as not registered.

## Configure it

**Warning:** each signed-in user with a role can search for actors, a viewer included. Benchdog
does not filter the result. Your `lookupActors` function must decide which actors the user can see.

```ts
import { createAdminApi } from '@benchdog-ts/admin-api'

createAdminApi({
  store,
  environments: [{ name: 'staging', promotesTo: 'production' }, { name: 'production' }],
  authenticate: request => currentUser(request),
  roleFor: (user, environment) => (user.isAdmin ? 'admin' : 'viewer'),
  groups: { staff: actor => actor.attributes?.staff === true },
  audience: {
    groups: [{ key: 'staff', description: 'The employees' }],
    actorTypes: [{ type: 'user', label: 'A person' }],
    lookupActors: async ({ q, ids, type, limit }, user) =>
      ids ? usersByActorId(ids, user) : searchUsers(q, { type, limit, user }),
  },
})
```

In the example, `usersByActorId` and `searchUsers` are your own functions. Each part of `audience`
is optional. Without `lookupActors`, the dashboard shows that actors take ids only.

The function gets the query and the signed-in user. It returns objects. Each object has an `id` (a
full actor id, for example `user:42`) and an optional `name` and `note`. The table shows the fields
of the query.

| Query field | Value                                                             |
| ----------- | ----------------------------------------------------------------- |
| `q`         | A text search. Not with `ids`.                                    |
| `ids`       | Exact actor ids. Not with `q`. If a request has both, `ids` wins. |
| `type`      | Optional. An actor type.                                          |
| `limit`     | Optional. From 1 to 50.                                           |

## The actor check

The actor check in the dashboard answers one question: is the flag on for this actor? It also shows
the step that decided. The check has two limits:

- The check knows only the id of the actor. An expression or a group function can read an attribute
  of the actor. Such a gate can give a different answer than in production.
- The percentage-of-time gate is random, so the answer can change on the next check.

## Groups and segments

An audience that a user edits in the dashboard and saves is a [segment](/operations/segments.md). A segment is not a group.
The dashboard does not edit groups, because they come from the code of your app.
