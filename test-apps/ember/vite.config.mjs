import { defineConfig } from 'vite'
import { extensions, classicEmberSupport, ember } from '@embroider/vite'
import { babel } from '@rollup/plugin-babel'
import { jig } from '@jig-ts/vite'

export default defineConfig({
  plugins: [
    // The stories page: `pnpm start` serves it at /jig/, `pnpm build:jig` builds it to dist-jig.
    jig(),
    classicEmberSupport(),
    ember(),
    babel({ babelHelpers: 'runtime', extensions }),
  ],
})
