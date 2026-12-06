import { authzHostContract } from '@benchdog-ts/authz-tests/host'
import { it, vi } from 'vitest'

import { adminApiContract } from '../src/index.js'
import { RUBY_CONTRACT, rubyHost } from './ruby-host.js'

if (RUBY_CONTRACT) {
  // Each request goes to a Ruby process, which is slow on a busy machine.
  vi.setConfig({ testTimeout: 30_000 })
  adminApiContract(
    'Rails engine',
    rubyHost('test-apps/rails', 'contract/server.rb', '/benchdog/api'),
  )
  // The Authz concern of benchdog-rails (A10c), with the same fixture as the TS hosts.
  authzHostContract(
    'Rails Authz concern',
    rubyHost('test-apps/rails', 'contract/server.rb', '/authz-contract'),
  )
} else {
  it.skip('Rails engine: admin API and Authz contracts (run `pnpm ruby:check`, which needs Ruby)')
}
