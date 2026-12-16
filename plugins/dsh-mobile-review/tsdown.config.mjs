const hostDeps = [
  '@deepseek-ai/cordis',
  '@deepseek-ai/schemastery',
  '@deepseek-ai/dsh-typert-protocol',
  '@deepseek-ai/dsh-typert-protocol/remote-info',
  'zod',
]

const clientDeps = [
  'react',
  'react/jsx-runtime',
  'zod',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-primitives/client',
]

export default [
  {
    entry: { index: 'src/index.js' },
    outDir: 'dist',
    format: 'esm',
    platform: 'node',
    target: 'node20',
    clean: false,
    dts: false,
    fixedExtension: false,
    tsconfig: false,
    deps: { neverBundle: hostDeps },
    outputOptions: { entryFileNames: 'index.js', codeSplitting: false },
  },
  {
    entry: { typert: 'src/typert.js' },
    outDir: 'dist',
    format: 'esm',
    platform: 'node',
    target: 'node20',
    clean: false,
    dts: false,
    fixedExtension: false,
    tsconfig: false,
    deps: { neverBundle: hostDeps },
    outputOptions: { entryFileNames: 'typert.js', codeSplitting: false },
  },
  {
    entry: { client: 'src/client/index.jsx' },
    outDir: 'dist',
    format: 'cjs',
    platform: 'neutral',
    target: 'es2020',
    clean: false,
    dts: false,
    fixedExtension: false,
    tsconfig: false,
    jsx: 'automatic',
    deps: { neverBundle: clientDeps },
    outputOptions: { entryFileNames: 'client.cjs', codeSplitting: false },
  },
]
