import { defineConfig } from 'tsup'

// JS only: `tsc --build` writes the declarations next to it.
export default defineConfig({
  // `replay` is a second entry: an app loads it (and rrweb) only when it records. `web-sdk` is a
  // third entry: an app loads it (and the OpenTelemetry web SDK) only when it asks for that SDK.
  entry: ['src/index.ts', 'src/replay.ts', 'src/web-sdk.ts'],
  // ESM only: every target loads it, Node 22 included (`require(esm)`).
  format: ['esm'],
  target: 'es2022',
  sourcemap: true,
  treeshake: true,
})
