import { expect, it } from 'vitest'
import { frameworkOf, parseStackLocation, reactInfoFromFiber, vueInfoFromInstance } from '../src/overlay/framework.js'

function frame(name: string, extra: Record<string, unknown> = {}) {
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

it('extracts React 19 component chain and the first user frame from _debugStack', () => {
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
    source: { file: '/src/Checkout.tsx', line: 42, column: 7 },
  })
  expect(parseStackLocation(stack)).toEqual({ file: '/src/Checkout.tsx', line: 42, column: 7 })
})

it('falls back to the return chain when React owner info is absent', () => {
  const button = frame('button', {
    tag: 5, type: 'button',
    return: frame('SubmitButton', { return: frame('App', { return: null }) }),
  })
  expect(reactInfoFromFiber(button)).toEqual({ name: 'react', components: ['App', 'SubmitButton'] })
  expect(parseStackLocation('    at <anonymous> (webpack-internal:///./src/App.tsx:8:3)')).toEqual({
    file: 'src/App.tsx', line: 8, column: 3,
  })
  expect(parseStackLocation('Error: x\n    at foo (node_modules/react-dom/client.js:1:1)')).toBeUndefined()
  expect(parseStackLocation('SubmitButton@http://localhost:5173/src/Checkout.tsx:7:2')).toEqual({
    file: '/src/Checkout.tsx', line: 7, column: 2,
  })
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
