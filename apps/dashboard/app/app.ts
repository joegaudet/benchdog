import '@ember-joinery/ember/tokens.css'
import '@ember-joinery/ember/joinery.css'
import '@ember-formwright/ember/theme.css'
// Lattice grids on the Joinery tokens. Its rules are in the `lattice` layer, after `joinery`.
import '@ember-lattice/theme/lattice.css'
import './styles/app.css'
import Application from '@ember/application'

// Joinery's tokens switch to the dark theme with a .dark class on <html>.
const dark = globalThis.matchMedia?.('(prefers-color-scheme: dark)')
const applyScheme = () => document.documentElement.classList.toggle('dark', dark?.matches === true)
applyScheme()
dark?.addEventListener('change', applyScheme)
import compatModules from '@embroider/virtual/compat-modules'
import Resolver from 'ember-resolver'
import loadInitializers from 'ember-load-initializers'
import config from 'benchdog-dashboard/config/environment'

export default class App extends Application {
  modulePrefix = config.modulePrefix
  podModulePrefix = config.podModulePrefix
  Resolver = Resolver.withModules(compatModules)
}

loadInitializers(App, config.modulePrefix, compatModules)
