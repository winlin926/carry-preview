import { expect, it } from 'vitest'
import { frameworkOf, parseStackLocation, reactInfoFromFiber, vueInfoFromInstance } from '../src/overlay/framework.js'

function frame(name: string, extra: Record<string, unknown> = {}): { type: unknown; _debugOwner: Record<string, unknown> | null; [key: string]: unknown } {
  return { type: { displayName: name }, _debugOwner: null, ...extra }
}

it('extracts React 18 component chain and _debugSource', () => {
  const button = frame('button', {
    tag: 5, type: 'button',
    _debugOwner: frame('SubmitButton', {
      _debugOwner: frame('CheckoutSheet', { _debugOwner: frame('App') }),
      _debugSource: { fileName: 'http://localhost:5173/src/Checkout.tsx?t=1', lineNumber: 18, columnNumber: 9 },
    }),
  })
  expect(reactInfoFromFiber(button)).toEqual({
    name: 'react',
    components: ['App', 'CheckoutSheet', 'SubmitButton'],
    source: { file: '/src/Checkout.tsx', line: 18, column: 9 },
  })
})

it('extracts React 19 component chain and only the source file from _debugStack', () => {
  const stack = [
    'Error: react-stack-top-frame',
    '    at jsxDEV (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:10:5)',
    '    at SubmitButton (http://localhost:5173/src/Checkout.tsx?t=99:42:7)',
    '    at renderWithHooks (http://localhost:5173/node_modules/.vite/deps/react-dom_client.js?v=1:20:3)',
  ].join('\n')
  const button = frame('button', {
    tag: 5, type: 'button',
    _debugOwner: frame('SubmitButton', {
      _debugOwner: frame('CheckoutSheet', { _debugOwner: frame('App') }),
      _debugStack: { stack },
    }),
  })
  expect(reactInfoFromFiber(button)).toEqual({
    name: 'react',
    components: ['App', 'CheckoutSheet', 'SubmitButton'],
    source: { file: '/src/Checkout.tsx' },
  })
  expect(parseStackLocation(stack)).toEqual({ file: '/src/Checkout.tsx' })
})

it('falls back to the return chain when React owner info is absent', () => {
  const button = frame('button', {
    tag: 5, type: 'button',
    return: frame('SubmitButton', { return: frame('App', { return: null }) }),
  })
  expect(reactInfoFromFiber(button)).toEqual({ name: 'react', components: ['App', 'SubmitButton'] })
  expect(parseStackLocation('    at <anonymous> (webpack-internal:///./src/App.tsx:8:3)')).toEqual({
    file: 'src/App.tsx',
  })
  expect(parseStackLocation('Error: x\n    at foo (node_modules/react-dom/client.js:1:1)')).toBeUndefined()
  expect(parseStackLocation('SubmitButton@http://localhost:5173/src/Checkout.tsx:7:2')).toEqual({
    file: '/src/Checkout.tsx',
  })
})

it('skips compiled bundles and normalizes dev-server and platform stack paths', () => {
  const next = [
    'Error: react-stack-top-frame',
    '    at Card (http://localhost:3000/_next/static/chunks/app/page-abc123.js:10:5)',
    '    at Card (webpack-internal:///(app-pages-browser)/./src/components/Card.tsx:88:12)',
  ].join('\n')
  expect(parseStackLocation(next)).toEqual({ file: 'src/components/Card.tsx' })
  expect(parseStackLocation('    at x (http://localhost:5173/@fs//home/me/app/src/Card.vue:3:1)')).toEqual({
    file: '/home/me/app/src/Card.vue',
  })
  expect(parseStackLocation('    at x (http://localhost:5173/@fs/C:/work/app/src/Card.tsx:3:1)')).toEqual({
    file: 'C:/work/app/src/Card.tsx',
  })
  expect(parseStackLocation('    at x (file:///C:/work/app/src/Card.tsx:3:1)')).toEqual({
    file: 'C:/work/app/src/Card.tsx',
  })
  expect(parseStackLocation('App/<@http://localhost:5173/src/App.tsx:5:2')).toEqual({ file: '/src/App.tsx' })
  expect(parseStackLocation('    at chrome-extension://abcdef/content.js:1:1')).toBeUndefined()
  expect(parseStackLocation('    at <anonymous>:1:1')).toBeUndefined()
  expect(parseStackLocation([
    '    at App (http://localhost:3000/static/js/bundle.js:1:2)',
    '    at x (http://localhost:3000/assets/index-a1B2c3.js:3:4)',
  ].join('\n'))).toBeUndefined()
  const compiledOnly = frame('button', {
    tag: 5, type: 'button',
    _debugOwner: frame('Card', {
      _debugStack: { stack: '    at Card (http://localhost:3000/_next/static/chunks/app/page-abc.js:1:2)' },
    }),
  })
  expect(reactInfoFromFiber(compiledOnly)).toEqual({ name: 'react', components: ['Card'] })
})

it('survives cyclic owner chains and throwing debug getters', () => {
  const a = frame('A')
  const b = frame('B', { _debugOwner: a })
  a._debugOwner = b
  expect(reactInfoFromFiber(frame('button', { tag: 5, type: 'button', _debugOwner: a }))).toEqual({
    name: 'react', components: ['B', 'A'],
  })
  const loop = frame('Same')
  loop._debugOwner = loop
  expect(reactInfoFromFiber(frame('button', { tag: 5, type: 'button', _debugOwner: loop }))).toEqual({
    name: 'react', components: ['Same'],
  })
  const throwingType = {
    get type(): never { throw new Error('boom') },
    _debugOwner: frame('Safe'),
  }
  expect(reactInfoFromFiber(frame('button', { tag: 5, type: 'button', _debugOwner: throwingType }))).toEqual({
    name: 'react', components: ['Safe'],
  })
  const throwOwner = Object.defineProperty(frame('button', { tag: 5, type: 'button' }), '_debugOwner', {
    get(): never { throw new Error('boom') },
  })
  Object.defineProperty(throwOwner, '_debugSource', {
    get(): never { throw new Error('boom') },
  })
  expect(reactInfoFromFiber(throwOwner)).toBeUndefined()
  const hostile = {
    get __reactFiber$test(): never { throw new Error('boom') },
  } as unknown as Element
  expect(frameworkOf(hostile)).toBeUndefined()
})

it('extracts Svelte and Astro source locations from element metadata', () => {
  const svelte = { __svelte_meta: { loc: { file: 'src/lib/Card.svelte', line: 3, column: 5 } } } as unknown as Element
  expect(frameworkOf(svelte)).toEqual({
    name: 'svelte', components: [], source: { file: 'src/lib/Card.svelte', line: 3, column: 5 },
  })
  const astroHost = {
    getAttribute: (name: string) => name === 'data-astro-source-file' ? 'src/components/Card.astro'
      : name === 'data-astro-source-loc' ? '12:4' : null,
  }
  const astro = { closest: () => astroHost } as unknown as Element
  expect(frameworkOf(astro)).toEqual({
    name: 'astro', components: [], source: { file: 'src/components/Card.astro', line: 12, column: 4 },
  })
  const plain = {} as unknown as Element
  expect(frameworkOf(plain)).toBeUndefined()
})

it('extracts Vue 3 component chain and source file from parent component instances', () => {
  const instance = {
    type: { __name: 'SubmitButton', __file: '/src/components/SubmitButton.vue' },
    parent: {
      type: { name: 'CheckoutSheet', __file: '/src/views/CheckoutSheet.vue' },
      parent: { type: { __name: 'App', __file: '/src/App.vue' }, parent: null },
    },
  }
  expect(vueInfoFromInstance(instance)).toEqual({
    name: 'vue',
    components: ['App', 'CheckoutSheet', 'SubmitButton'],
    source: { file: '/src/components/SubmitButton.vue' },
  })
  expect(vueInfoFromInstance({ type: { __file: 'src/Card.vue' } })).toMatchObject({
    name: 'vue', components: ['Card'], source: { file: 'src/Card.vue' },
  })
  expect(vueInfoFromInstance(null)).toBeUndefined()
})
