// Which zero-argument calls a template reads as the called function's
// returned expression (`localCallBodies`) and which it refuses
// (`uninlinableLocalCalls`), against metadata built by the real pipeline. The
// rendered values are asserted by the conformance fixtures
// `memo-local-function-named-like-prop`, `signal-seed-local-function-named-like-prop`,
// `markup-local-function-named-like-prop` and `local-bindings-named-like-props`.

import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { buildMetadata } from '../compiler'
import { localCallBodies, uninlinableLocalCalls } from '../local-call-body'
import { stringifyParsedExpr } from '../expression-parser'
import { jsxToIR } from '../jsx-to-ir'

function metadataFor(body: string, signature = 'props: { value?: number }', preamble = '') {
  return buildMetadata(analyzeComponent(`
    'use client'
    import { createSignal } from '@barefootjs/client'
    ${preamble}
    export function C(${signature}) {
      ${body}
      return <p>x</p>
    }
  `, 'C.tsx'))
}

function bodies(metadata: ReturnType<typeof metadataFor>): Record<string, string> {
  return Object.fromEntries([...localCallBodies(metadata)].map(([name, c]) => [`${name}@${c.scope}`, stringifyParsedExpr(c.body)]))
}

describe('localCallBodies', () => {
  test('a component function named like a typed prop the body never binds', () => {
    expect(bodies(metadataFor('function value() { return 1 }'))).toEqual({ 'value@component': '1' })
  })

  test('a zero-param arrow const and a module function', () => {
    const m = metadataFor('const value = () => 1', 'props: { value?: number }', "function tag() { return 'T' }")
    expect(bodies(m)).toEqual({ 'value@component': '1', 'tag@module': '"T"' })
  })

  test('a function with a parameter or a multi-statement body is not listed', () => {
    expect(bodies(metadataFor('function a(n: number) { return n } function b() { const v = 1; return v }'))).toEqual({})
  })

  test('a module function a destructured parameter of the same name hides', () => {
    expect(bodies(metadataFor('', '{ tag }: { tag?: string }', "function tag() { return 'T' }"))).toEqual({})
  })

  test('a module function a body destructure of the prop hides', () => {
    expect(bodies(metadataFor('const { tag } = props', 'props: { tag?: string }', "function tag() { return 'T' }"))).toEqual({})
  })
})

describe('lexical resolution', () => {
  // The rendered refusal is `signal-seed-uninlinable-local-function-hides-module-function`.
  test('a component function a template cannot inline hides the module function of its name', () => {
    const m = metadataFor('function value() { const x = 2; return x }', 'props: { value?: number }', 'function value() { return 1 }')
    expect(bodies(m)).toEqual({})
    expect([...uninlinableLocalCalls(m)]).toEqual(['value'])
    // A module function's body still calls the module's.
    expect(Object.fromEntries([...localCallBodies(m, 'module')].map(([n, c]) => [n, stringifyParsedExpr(c.body)]))).toEqual({ value: '1' })
  })

  test('a component arrow const with a parameter hides the module function of its name', () => {
    const m = metadataFor('const value = (a?: number) => 2', 'props: { value?: number }', 'function value() { return 1 }')
    expect(bodies(m)).toEqual({})
    expect([...uninlinableLocalCalls(m)]).toEqual(['value'])
  })

  test('a function declared inside a nested function hides nothing', () => {
    const m = metadataFor("function inner() { function tag() { return 'X' } return tag() }", 'props: {}', "function tag() { return 'T' }")
    expect(bodies(m)['tag@module']).toBe('"T"')
  })

  test("a module function's call of another function is the module's, inlined in module scope", () => {
    const m = metadataFor("function inner() { return 'component' }", 'props: {}', "function inner() { return 'module' } function outer() { return inner() }")
    expect(bodies(m)).toEqual({ 'inner@component': '"component"', 'outer@module': '"module"' })
  })

  test('a module function calling one a template cannot inline is not inlinable either', () => {
    const m = metadataFor('', 'props: {}', 'function inner() { const x = 1; return x } function outer() { return inner() }')
    expect(bodies(m)).toEqual({})
    expect([...uninlinableLocalCalls(m)].sort()).toEqual(['inner', 'outer'])
  })

  test('a module function calling itself is not inlinable', () => {
    const m = metadataFor('', 'props: {}', 'function loop(): number { return loop() }')
    expect(bodies(m)).toEqual({})
    expect([...uninlinableLocalCalls(m)]).toEqual(['loop'])
  })
})

test('a bare local function in text lowers to empty while other reads keep their bindings', () => {
  const ctx = analyzeComponent(`
    'use client'
    import { createSignal } from '@barefootjs/client'
    import { Child } from './Child'
    export function C(props: { value?: number }) {
      function value() { return 1 }
      const [rows] = createSignal([2, 3])
      return <p>{value}{value()}{props.value}
        <Child callback={value} />
        {rows().map(value => <b key={value}>{value}</b>)}
      </p>
    }
  `, 'C.tsx')
  const root = jsxToIR(ctx)
  expect(root?.type).toBe('element')
  if (root?.type !== 'element') return

  const [read, call, prop, child, loop] = root.children
  expect(read).toMatchObject({ expr: "''", parsed: { kind: 'literal', literalType: 'string', value: '' } })
  expect(call).toMatchObject({ parsed: { kind: 'call', callee: { kind: 'identifier', name: 'value' } } })
  expect(prop).toMatchObject({ expr: 'props.value' })
  expect(child).toMatchObject({
    type: 'component',
    props: [{ name: 'callback', value: { parsed: { kind: 'identifier', name: 'value' } } }],
  })
  expect(loop).toMatchObject({
    type: 'loop',
    children: [{ children: [{ parsed: { kind: 'identifier', name: 'value' } }] }],
  })
})

test.each(['??', '||'])('a bare local function selected by %s renders as empty text', operator => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: number }) {
      function value() { return 1 }
      return <p>{(value) ${operator} <i>fallback</i>}</p>
    }
  `, 'C.tsx')
  expect(jsxToIR(ctx)).toMatchObject({
    type: 'element',
    children: [{
      type: 'conditional',
      parsedCondition: { kind: 'literal', literalType: 'boolean', value: true },
      whenTrue: { parsed: { kind: 'literal', literalType: 'string', value: '' } },
    }],
  })
})

test.each(['??', '||'])('a scalar %s fallback selects the bare function and renders empty text', operator => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: number }) {
      function value() { return 1 }
      return <p>{((value as unknown) ${operator} 'fallback')}</p>
    }
  `, 'C.tsx')
  expect(jsxToIR(ctx)).toMatchObject({
    type: 'element',
    children: [{ parsed: { kind: 'literal', literalType: 'string', value: '' } }],
  })
})

test('selected function reads lower in fallback operands, ternary arms and interpolations', () => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: number; pick: boolean }) {
      function value() { return 1 }
      return <p title={\`fn:\${value}\`} data-test={value ? 'yes' : 'no'}>
        {props.value ?? value}{props.value || value}{props.pick && value}
        {props.pick ? (value) : (value as unknown)}{\`fn:\${value || 'unused'}\`}</p>
    }
  `, 'C.tsx')
  const empty = { kind: 'literal', literalType: 'string', value: '' }
  expect(jsxToIR(ctx)).toMatchObject({
    attrs: [
      { name: 'title', value: { kind: 'template', parts: [
        { type: 'string', value: 'fn:' },
        { type: 'expression', parsed: { kind: 'literal', value: 'function value() { return 1 }' } },
        { type: 'string', value: '' },
      ] } },
      { name: 'data-test', value: { kind: 'template', parts: [{ type: 'ternary', condition: 'true' }] } },
    ],
    children: [
      { parsed: { kind: 'logical', op: '??', right: empty } },
      { parsed: { kind: 'logical', op: '||', right: empty } },
      { whenTrue: { parsed: empty } },
      { whenTrue: { parsed: empty }, whenFalse: { parsed: empty } },
      { parsed: { kind: 'template-literal', parts: [
        { type: 'string', value: 'fn:' },
        { type: 'expression', expr: { kind: 'literal', value: 'function value() { return 1 }' } },
      ] } },
    ],
  })
})

test.each(['value && <b>yes</b>', 'value ? <b>yes</b> : <i>no</i>', "(value || '') ? <b>yes</b> : <i>no</i>"])(
  'a bare local function used in the JSX test %s is truthy',
  expression => {
    const ctx = analyzeComponent(`
      'use client'
      export function C(props: { value?: number }) {
        function value() { return 1 }
        return <p>{${expression}}</p>
      }
    `, 'C.tsx')
    expect(jsxToIR(ctx)).toMatchObject({
      children: [{
        type: 'conditional',
        parsedCondition: { kind: 'literal', literalType: 'boolean', value: true },
        whenTrue: { type: 'element', tag: 'b' },
      }],
    })
  },
)

test.each([
  ['module literal', 'const value = 42', '', { kind: 'literal', literalType: 'number', value: 42 }],
  ['component binding', '', 'const value = 0', { kind: 'identifier', name: 'value' }],
])('a branch-local function leaves the enclosing %s visible outside its block', (_label, moduleBinding, componentBinding, fallback) => {
  const ctx = analyzeComponent(`
    'use client'
    ${moduleBinding}
    export function C(props: { early: boolean }) {
      ${componentBinding}
      if (props.early) {
        function value() { return 1 }
        return <p>{value}</p>
      }
      return <p>{value}</p>
    }
  `, 'C.tsx')
  expect(jsxToIR(ctx)).toMatchObject({
    type: 'if-statement',
    consequent: { children: [{ parsed: { kind: 'literal', literalType: 'string', value: '' } }] },
    alternate: { children: [{ parsed: fallback }] },
  })
})

describe('uninlinableLocalCalls', () => {
  test('lists the functions a template cannot inline, not the ones it can', () => {
    const m = metadataFor('function a(n: number) { return n } function b() { const v = 1; return v } function c() { return 1 }')
    expect([...uninlinableLocalCalls(m)].sort()).toEqual(['a', 'b'])
  })

  test('a signal getter is not a function call to refuse', () => {
    expect([...uninlinableLocalCalls(metadataFor('const [n] = createSignal(0)'))]).toEqual([])
  })
})
