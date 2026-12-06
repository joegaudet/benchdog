# @benchdog-ts/identity-firebase

Firebase Authentication identity for `@benchdog-ts/authz`, on `@benchdog-ts/identity-oidc`.

```ts
import { firebaseIdentity, fromFirebaseIdToken } from '@benchdog-ts/identity-firebase'

const identity = firebaseIdentity({ projectId: 'demo-project' })
const principal = await identity.principalFrom({ token: idToken })
// or, with firebase-admin: fromFirebaseIdToken(await getAuth().verifyIdToken(idToken))
```

- Custom claims are top-level: `roles` from `roles`.
- `tenant` from `firebase.tenant` (Identity Platform multi-tenancy).
- `attributes.amr` is `[firebase.sign_in_provider]`.
