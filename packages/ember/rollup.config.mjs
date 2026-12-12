import { babel } from '@rollup/plugin-babel'
import { Addon } from '@embroider/addon-dev/rollup'

const addon = new Addon({ srcDir: 'src', destDir: 'dist' })

/** @type {import('rollup').RollupOptions} */
export default {
  output: addon.output(),
  plugins: [
    addon.publicEntrypoints([
      'index.js',
      'test-support.js',
      'consent.js',
      'services/benchdog.js',
      'services/benchdog-consent.js',
      'authz.js',
      'services/authz.js',
      'authz-harnesses.js',
      'authz-test-support.js',
      'toolbar.js',
      'authz-member-list.js',
    ]),
    // Apps get the service without a file of their own.
    addon.appReexports(['services/benchdog.js', 'services/benchdog-consent.js']),
    addon.dependencies(),
    babel({ extensions: ['.js', '.gjs', '.ts', '.gts'], babelHelpers: 'bundled' }),
    addon.gjs(),
    addon.declarations(
      'declarations',
      'ember-tsc --declaration --emitDeclarationOnly --noEmit false',
    ),
    addon.clean(),
  ],
}
