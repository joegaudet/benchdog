import { it, vi } from 'vitest'

import { adminApiContract } from '../src/index.js'
import { RUBY_CONTRACT, rubyHost } from './ruby-host.js'

if (RUBY_CONTRACT) {
  // The first test boots the Ruby server.
  vi.setConfig({ testTimeout: 30_000 })
  adminApiContract(
    'Rails engine',
    rubyHost('test-apps/rails', 'contract/server.rb', '/benchdog/api'),
  )
} else {
  it.skip('Rails engine: admin API contract (run `pnpm ruby:check`, which needs Ruby)')
}
