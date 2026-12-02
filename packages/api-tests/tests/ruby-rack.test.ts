import { it, vi } from 'vitest'

import { adminApiContract } from '../src/index.js'
import { RUBY_CONTRACT, rubyHost } from './ruby-host.js'

if (RUBY_CONTRACT) {
  // Each request goes to a Ruby process, which is slow on a busy machine.
  vi.setConfig({ testTimeout: 30_000 })
  adminApiContract(
    'Ruby Rack app',
    rubyHost('ruby/benchdog', 'spec/contract/server.rb', '/benchdog/api'),
  )
} else {
  it.skip('Ruby Rack app: admin API contract (run `pnpm ruby:check`, which needs Ruby)')
}
