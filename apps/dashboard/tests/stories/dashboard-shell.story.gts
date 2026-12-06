import type { PlayContext } from '@jig-ts/harnessed'

import DashboardShell from 'benchdog-dashboard/components/dashboard-shell'
import { DashboardShellHarness } from '../harnesses/shell.ts'

const environments = ['staging', 'production']
const noop = () => {}

// FR-19: the frame of each dashboard page, a fullscreen Joinery AppShell. Production gets the banner.
export const story = {
  name: 'Dashboard/Shell',
  parameters: { order: 15 },
  harness: DashboardShellHarness,
  play: async ({ env }: PlayContext<DashboardShellHarness>) => {
    const shell = new DashboardShellHarness(env)
    await shell.isFullscreen().should.be.true()
    await shell.sidebarLabel().should.equal('Main')
    await shell.navLinks().should.eql(['Flags', 'Replays'])
    await shell.environment().should.equal('production')
    await shell.liveBanner().should.equal('production')
    await shell.user().should.equal('J joe Admin')
  },
}

export const template = <template>
  <DashboardShell @environment="production" @environments={{environments}} @userId="joe" @role="Admin" @live={{true}} @onEnvironmentChange={{noop}}>
    <:nav>
      <a href="#/">Flags</a>
      <a href="#/replays">Replays</a>
    </:nav>
    <:default>
      <h1>Flags</h1>
      <p>The content of the page is here. Only this part scrolls.</p>
    </:default>
  </DashboardShell>
</template>
