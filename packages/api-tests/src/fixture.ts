import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { MemoryObserveConfigStore, MemoryStore } from '@benchdog-ts/core'
import { MemoryObserveStore } from '@benchdog-ts/observe'

import { SENT_EMAILS } from './alert-outbox.js'
import { CONTRACT_FIXTURE, OBSERVE_FIXTURE } from './index.js'
import type { Host } from './index.js'

type Name = keyof typeof CONTRACT_FIXTURE.roles
type Role = 'admin' | 'editor' | 'approver' | 'viewer'

/** The admin API options for the contract fixture, with a new, empty store. */
export function contractOptions() {
  return {
    store: new MemoryStore(),
    environments: CONTRACT_FIXTURE.environments.map(e => ({ ...e })),
    authenticate(request: Request) {
      const id = request.headers.get('authorization')?.replace(/^Bearer /, '')
      return id && id in CONTRACT_FIXTURE.roles ? { id } : null
    },
    roleFor(user: { id: string }, environment: string): Role | null {
      const roles = CONTRACT_FIXTURE.roles[user.id as Name] as Record<string, Role>
      return roles[environment] ?? null
    },
    cronSecret: CONTRACT_FIXTURE.cronSecret,
    references: {
      ...CONTRACT_FIXTURE.references,
      references: Object.fromEntries(
        Object.entries(CONTRACT_FIXTURE.references.references).map(([k, list]) => [k, [...list]]),
      ),
    },
    groups: { staff: (actor: { id: string }) => actor.id === 'user:alice' },
    audience: {
      groups: CONTRACT_FIXTURE.audience.groups.map(g => ({ ...g })),
      actorTypes: CONTRACT_FIXTURE.audience.actorTypes.map(t => ({ ...t })),
      lookupActors({ q, ids }: { q?: string; ids?: string[] }) {
        const text = (q ?? '').toLowerCase()
        return CONTRACT_FIXTURE.audience.actors
          .filter(a =>
            ids
              ? ids.includes(a.id)
              : a.id.toLowerCase().includes(text) || a.name.toLowerCase().includes(text),
          )
          .map(a => ({ ...a }))
      },
    },
    actorFor(_request: Request, user: { id: string } | null) {
      return user ? { id: `user:${user.id}` } : undefined
    },
  }
}

/**
 * The admin API options for the Observe contract: {@link contractOptions}, and, when `observe` is
 * `true`, a memory Observe store with `OBSERVE_FIXTURE` and an empty Observe config store.
 */
export function observeContractOptions(observe: boolean) {
  if (!observe) return contractOptions()
  SENT_EMAILS.length = 0
  const store = new MemoryObserveStore()
  store.ingestLogs(OBSERVE_FIXTURE.logs)
  store.ingestTraces(OBSERVE_FIXTURE.traces)
  return {
    ...contractOptions(),
    observe: store,
    privacy: store,
    sourceMaps: store,
    observeConfig: new MemoryObserveConfigStore(),
    sendEmail: async (email: { to: string; subject: string; text: string }) =>
      void SENT_EMAILS.push({ ...email }),
  }
}

/** Serves a Node request handler on a free port, for a contract run. */
export function listenNode(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  mount: string,
): Promise<Host> {
  const server = createServer(handler)
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      resolve({
        baseUrl: `http://127.0.0.1:${port}${mount}`,
        close: () =>
          new Promise<void>(done => {
            server.closeAllConnections()
            server.close(() => done())
          }),
      })
    })
  })
}
