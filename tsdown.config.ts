import type { UserConfig } from 'tsdown'

const overlay: UserConfig = {
  entry: { overlay: 'src/overlay/index.ts' },
  outDir: 'dist',
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  clean: false,
  dts: false,
  fixedExtension: false,
  deps: { onlyBundle: false },
  outputOptions: { entryFileNames: 'overlay.js', codeSplitting: false },
}

const capture: UserConfig = {
  entry: { capture: 'src/overlay/capture.ts' },
  outDir: 'dist',
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  clean: false,
  dts: false,
  fixedExtension: false,
  deps: { onlyBundle: false },
  outputOptions: { entryFileNames: 'capture.js', codeSplitting: false },
}

export default [overlay, capture]
