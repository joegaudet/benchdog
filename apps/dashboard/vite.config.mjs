import { defineConfig } from 'vite'
import { extensions, classicEmberSupport, ember } from '@embroider/vite'
import { babel } from '@rollup/plugin-babel'

// Relative asset paths and hash routes: a host can mount the built dashboard at any path.
export default defineConfig({
  base: './',
  plugins: [classicEmberSupport(), ember(), babel({ babelHelpers: 'runtime', extensions })],
})
