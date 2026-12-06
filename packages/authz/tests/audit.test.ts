import { describe, expect, it } from 'vitest'

import { authzAuditCanonical, hashAuthzAuditEntry, verifyAuthzAuditChain } from '../src/index.js'
import type { AuthzAuditEntry } from '../src/index.js'
import vectors from '../../../spec/vectors/authz/audit.json' with { type: 'json' }

describe('spec/vectors/authz/audit.json (SPEC 11.10)', () => {
  for (const e of vectors.entries) {
    it(`${e.name}: canonical JSON and hash`, async () => {
      expect(authzAuditCanonical(e.entry)).toBe(e.canonical)
      expect(await hashAuthzAuditEntry(e.entry as Omit<AuthzAuditEntry, 'hash'>)).toBe(e.hash)
    })
  }
  for (const c of vectors.chains) {
    it(c.name, async () => {
      expect(await verifyAuthzAuditChain(c.entries as AuthzAuditEntry[])).toEqual(c.expect)
    })
  }
})
