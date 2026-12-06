import type { PlayContext } from '@jig-ts/harnessed'

import CodeLinksBox from 'benchdog-dashboard/components/code-links-box'
import StackView from 'benchdog-dashboard/components/stack-view'
import { CARD_ERROR_FRAMES, PAYMENT_DECLINED_FRAMES } from 'benchdog-dashboard/demo-trace'
import { StackViewHarness } from '../harnesses/trace.ts'

const SHA = '3f9a2c1d8e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c'
const web = { repositoryUrl: 'https://github.com/alder/shop', commit: SHA, pathMaps: [{ from: 'src/', to: 'web/src/' }] }
const api = { repositoryUrl: 'https://github.com/alder/shop', commit: SHA, pathMaps: [{ from: 'app/', to: 'api/app/' }] }
const causes = [
  {
    service: 'shop-api',
    release: '1.2',
    releaseCode: api,
    type: 'PaymentDeclined',
    message: 'card_declined',
    frames: PAYMENT_DECLINED_FRAMES,
  },
]
const raw = 'CardError: Your card was declined.\n    at placeOrder (src/checkout/checkout.ts:88:11)'

export const story = {
  name: 'Observe/Stack view and code links',
  parameters: { order: 13 },
  harness: StackViewHarness,
  play: async ({ env }: PlayContext<StackViewHarness>) => {
    const stack = new StackViewHarness(env)
    await stack.mode().should.equal('In app')
    await stack.frames().should.have.length(3)
    await stack.causeFrames().should.have.length(3)
    await stack.hostLink('placeOrder').should.contain('/web/src/checkout/checkout.ts#L88')
  },
}

export const template = <template>
  <div class="bd-issue-code" style="max-width: 1100px">
    <StackView @type="CardError" @message="Your card was declined." @frames={{CARD_ERROR_FRAMES}} @raw={{raw}} @service="shop-web" @release="1.2" @releaseCode={{web}} @causes={{causes}} />
    <CodeLinksBox @releaseCode={{web}} @release="1.2" />
  </div>
</template>
