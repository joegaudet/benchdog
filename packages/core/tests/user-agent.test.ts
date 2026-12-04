import '@harnessed-ts/should/register'

import { ComponentHarness, Harness, testId } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { describe, it } from 'vitest'

import { deviceName, userAgentInfo } from '../src/index.js'

/** The user agent helpers as a harness: each result as one line of text. */
class UserAgentHarness extends ComponentHarness {
  static create(): UserAgentHarness {
    return new UserAgentHarness({ driver: 'none' })
  }

  /** `<browser> <version> on <os> <os version>`, with `-` for an empty part. */
  async info(userAgent: string, platformVersion?: string): Promise<string> {
    const i = userAgentInfo(userAgent, platformVersion)
    return `${i.browser || '-'} ${i.browserVersion || '-'} on ${i.os || '-'} ${i.osVersion || '-'}`
  }

  async device(userAgent: string): Promise<string> {
    return deviceName(userAgent)
  }
}
Harness({ host: testId('benchdog-user-agent') as Selector })(
  UserAgentHarness as abstract new (env: EnvConfig, parentScope?: readonly Selector[]) => unknown,
  undefined as never,
)

const MAC_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const WIN_EDGE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86'
const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'
const LINUX_FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

describe('userAgentInfo and deviceName', () => {
  const ua = UserAgentHarness.create()

  it('reads the browser and the OS of the common browsers', async () => {
    await ua.info(MAC_CHROME).should.equal('Chrome 131 on macOS 10.15.7')
    await ua.info(WIN_EDGE).should.equal('Edge 131 on Windows 10')
    await ua.info(IPHONE_SAFARI).should.equal('Safari 17 on iOS 17.2')
    await ua.info(LINUX_FIREFOX).should.equal('Firefox 133 on Linux -')
    await ua.info(ANDROID_CHROME).should.equal('Chrome 131 on Android 14')
    await ua.info('curl/8.0').should.equal('- - on - -')
  })

  it('uses the platform version of the client hints, because the user agent freezes it', async () => {
    await ua.info(MAC_CHROME, '15.1.0').should.equal('Chrome 131 on macOS 15')
    await ua.info(WIN_EDGE, '15.0.0').should.equal('Edge 131 on Windows 11')
  })

  it('gives the short device text of the replay list', async () => {
    await ua.device(MAC_CHROME).should.equal('Chrome 131 · macOS')
    await ua.device(IPHONE_SAFARI).should.equal('Safari 17 · iOS')
    await ua.device('').should.equal('')
  })
})
