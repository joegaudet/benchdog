import compatModules from '@embroider/virtual/compat-modules'
import { startJig } from '@jig-ts/ember'
import { harnessed } from '@jig-ts/harnessed'
import '@harnessed-ts/should/register'
import App from 'test-app/app'
import config from 'test-app/config/environment'

void startJig({
  App,
  config,
  modules: compatModules,
  title: 'Benchdog',
  stories: import.meta.glob('../tests/stories/**/*.story.gts', { eager: true }),
  docs: import.meta.glob('../tests/stories/**/*.docs.md', { eager: true }),
  start: 'Benchdog/Introduction',
  // A story names its harness from @benchdog-ts/ember/test-support, and its play function drives it.
  plugins: [harnessed()],
})
