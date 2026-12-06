import compatModules from '@embroider/virtual/compat-modules'
import { startJig } from '@jig-ts/ember'
import { harnessed } from '@jig-ts/harnessed'
import '@harnessed-ts/should/register'
import App from 'benchdog-dashboard/app'
import config from 'benchdog-dashboard/config/environment'

void startJig({
  App,
  config,
  modules: compatModules,
  title: 'Benchdog dashboard',
  stories: import.meta.glob('../tests/stories/**/*.story.gts', { eager: true }),
  docs: import.meta.glob('../tests/stories/**/*.docs.md', { eager: true }),
  start: 'Observe/Introduction',
  // A story names its harness from tests/harnesses, and its play function drives it.
  plugins: [harnessed()],
})
