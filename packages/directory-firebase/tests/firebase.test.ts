import { describe, expect, it } from 'vitest'

import { firebaseDirectory } from '../src/index.js'
import type { FirebaseAuthLike, FirebaseUserRecord } from '../src/index.js'

/** A firebase-admin Auth in memory, with the methods that the adapter calls. */
function fakeAuth(): FirebaseAuthLike & {
  users: Map<string, FirebaseUserRecord>
  links: string[]
} {
  const users = new Map<string, FirebaseUserRecord>([
    [
      'uid1',
      {
        uid: 'uid1',
        email: 'ana@x.com',
        displayName: 'Ana',
        disabled: false,
        customClaims: { roles: ['editor'], plan: 'pro' },
      },
    ],
  ])
  const links: string[] = []
  return {
    users,
    links,
    listUsers: async () => ({ users: [...users.values()] }),
    getUser: async uid => {
      const u = users.get(uid)
      if (!u) throw Object.assign(new Error('no user'), { code: 'auth/user-not-found' })
      return u
    },
    createUser: async ({ email, displayName }) => {
      const u = { uid: `uid${users.size + 1}`, email, displayName, disabled: false }
      users.set(u.uid, u)
      return u
    },
    updateUser: async (uid, props) => Object.assign(users.get(uid)!, props),
    deleteUser: async uid => void users.delete(uid),
    setCustomUserClaims: async (uid, claims) =>
      void (users.get(uid)!.customClaims = claims ?? undefined),
    generatePasswordResetLink: async email => (links.push(email), `https://reset/${email}`),
  }
}

describe('firebaseDirectory (firebase-admin)', () => {
  it('lists, gets, invites (a user and a reset link), disables, enables, sets roles and removes', async () => {
    const auth = fakeAuth()
    const dir = firebaseDirectory({ auth })
    expect(await dir.list({ query: 'ana' })).toEqual({
      users: [{ id: 'uid1', email: 'ana@x.com', name: 'Ana', blocked: false, roles: ['editor'] }],
    })
    expect(await dir.get('nope')).toBeNull()
    expect(await dir.invite({ email: 'bo@x.com', roles: ['viewer'] })).toEqual({ id: 'uid2' })
    expect(auth.links).toEqual(['bo@x.com'])
    expect(auth.users.get('uid2')!.customClaims).toEqual({ roles: ['viewer'] })
    await dir.block('uid1')
    expect(auth.users.get('uid1')!.disabled).toBe(true)
    await dir.unblock('uid1')
    await dir.setIdpRoles('uid1', ['admin'])
    expect(auth.users.get('uid1')!.customClaims).toEqual({ roles: ['admin'], plan: 'pro' })
    await dir.remove('uid1')
    expect(auth.users.has('uid1')).toBe(false)
  })
})
