/**
 * `if (c) return null` before a single element renders that element
 * conditionally (spec/compiler.md "`return null` guards"). Other shapes
 * compile as they did.
 */
import { describe, expect, test } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { compileJSX } from '../compiler'
import { jsxToIR } from '../jsx-to-ir'
import { TestAdapter } from '../adapters/test-adapter'

const source = (body: string) => `
'use client'
import { createContext, createEffect, createSignal, onMount } from '@barefootjs/client'
const Ctx = createContext('')
export function G(props: { a?: boolean; c: boolean; b?: string; n?: number; header?: unknown; node?: JSX.Element; user?: { name: string }; children?: unknown; fn?: () => void; list?: string[]; obj?: { n: string }; rec?: Record<string, string>; mix?: string | number }) {
  ${body}
}
`
const ir = (body: string) => jsxToIR(analyzeComponent(source(body), 'G.tsx'))!

describe('return-null guards', () => {
  test('the element becomes the false arm of a comment-scoped conditional', () => {
    expect(ir(`if (props.a) return null
  return <div />`)).toMatchObject({
      type: 'fragment',
      needsScopeComment: true,
      children: [{ type: 'conditional', condition: 'props.a', whenTrue: { expr: 'null' }, whenFalse: { type: 'element' } }],
    })
  })

  test('two guards join into one condition', () => {
    expect(ir(`if (props.a) return null
  if (!props.c) { return null }
  return <div />`)).toMatchObject({ children: [{ condition: `(props.a) || (!props.c)` }] })
  })

  test.each([
    'props.a', '!props.a && props.c', 'props.a || !props.c', '!on()', 'from()',
  ])('a condition of boolean reads is lowered: %s', (condition) => {
    expect(ir(`const [on] = createSignal(false)
  const [from] = createSignal(props.a)
  if (${condition}) return null
  return <div />`)).toMatchObject({ children: [{ type: 'conditional' }] })
  })

  // Every host tests these with JavaScript truthiness.
  test.each([
    '!props.b', 'props.b', 'props.n', '!props.n', '!on() || !count()', 'props.a && props.b',
  ])('a condition of string or number reads is lowered: %s', (condition) => {
    expect(ir(`const [on] = createSignal('')
  const [count] = createSignal(props.n)
  if (${condition}) return null
  return <div />`)).toMatchObject({ children: [{ type: 'conditional' }] })
  })

  // Hosts disagree on the truthiness of other values.
  test.each([
    'props.fn', '!props.list', 'props.obj', 'props.rec', 'props.header', 'props.node', 'props.user?.name',
    'props.a && props.obj', 'list()', 'any()', '!props.mix',
  ])('a condition not proven a scalar is left ignored: %s', (condition) => {
    expect(ir(`const [list] = createSignal<string[]>([])
  const [any] = createSignal(props.header)
  if (${condition}) return null
  return <div />`)).not.toMatchObject({ children: [{ type: 'conditional' }] })
  })

  // A comparison reads a host zero value or `null` differently from JS.
  test.each([
    'props.b === "off"', 'props.n > 0', 'props.b !== undefined', 'props.b == null', 'true',
    'window.innerWidth < 600', '!localStorage.getItem("k")', '!props.user.name', 'Math.random()',
    '!local', '!wide()', 'typeof document', '!Array.isArray(props.a)',
  ])('any other condition is left ignored: %s', (condition) => {
    expect(ir(`const local = props.b
  const [wide] = createSignal(window.innerWidth > 0)
  if (${condition}) return null
  return <div />`)).not.toMatchObject({ children: [{ type: 'conditional' }] })
  })

  test.each([
    'props.b', 'props.n', 'props.a', '`x ${props.b}`', 'props.b ?? "none"', 'count()', '"lit"',
  ])('primitive text is lowered: {%s}', (text) => {
    expect(ir(`const [count] = createSignal(0)
  if (props.a) return null
  return <div><em>{${text}}</em></div>`)).toMatchObject({ children: [{ type: 'conditional' }] })
  })

  // Text that may hold nodes is not rebuilt as nodes by a conditional branch.
  test.each([
    'props.header', 'props.node', 'props["children"]', 'props["header"]', 'props.user', 'props.user.name',
    'local', 'render()', 'props.a && <b />', 'props.a ? <b /> : null', '[1].map(n => <li key={n} />)',
  ])('text not proven primitive is left ignored: {%s}', (text) => {
    // Declare a local only for the case that reads it, so it excludes no other.
    const local = text === 'local' ? 'const local = props.header'
      : text === 'render()' ? 'const render = () => props.header' : ''
    expect(ir(`${local}
  if (props.a) return null
  return <div><em>{${text}}</em></div>`)).not.toMatchObject({ children: [{ type: 'conditional' }] })
  })

  // A `@client` expression gets its own effect, outside the branch.
  test.each([
    '<div>{/* @client */ props.b}</div>',
    '<div title={/* @client */ props.b} />',
    '<div><p>{/* @client */ props.b}</p></div>',
  ])('a @client expression is left ignored: %s', (element) => {
    expect(ir(`if (props.a) return null
  return ${element}`)).not.toMatchObject({ children: [{ type: 'conditional' }] })
  })

  test('the guard is not an init statement', () => {
    const result = compileJSX(source(`if (props.a) return null
  return <div />`), 'G.tsx', { adapter: new TestAdapter() })
    expect(result.files.find(f => f.type === 'clientJs')!.content).not.toContain('return null')
  })

  test.each([
    ['a fragment final return', `if (props.a) return null
  return <><div /></>`],
    ['a component final return', `if (props.a) return null
  return <Child />`],
    ['another return', `if (props.a) return null
  switch (props.b) { case 'x': return null }
  return <div />`],
    ['a guard that does more than return', `if (props.a) { console.log(1); return null }
  return <div />`],
    ['a JSX spread', `if (props.a) return null
  return <div {...props} />`],
    ['children', `if (props.a) return null
  return <div>{props.children}</div>`],
    ['a context provider', `if (props.a) return null
  return <div><Ctx.Provider value="x"><i /></Ctx.Provider></div>`],
    ['a child component', `if (props.a) return null
  return <div><Child n={props.b} /></div>`],
    ['a child component behind a local', `const row = <Child />
  if (props.a) return null
  return <div>{row}</div>`],
    ['a child component in a list', `if (props.a) return null
  return <ul>{[1].map(n => <Child key={n} />)}</ul>`],
    ['a declaration after the guard', `if (props.a) return null
  const n = props.b!.length
  return <div>{n}</div>`],
    ['a statement after the guard', `if (props.a) return null
  console.log(props.b!.length)
  return <div />`],
    ['a signal after the guard', `if (props.a) return null
  const [n] = createSignal(props.b)
  return <div>{n()}</div>`],
    ['an effect, which the guard skips', `createEffect(() => console.log(props.b!.length))
  if (props.a) return null
  return <div />`],
    ['an onMount, which the guard skips', `onMount(() => console.log(props.b!.length))
  if (props.a) return null
  return <div />`],
  ])('%s leaves the root as it was', (_name, body) => {
    expect(ir(body)).not.toMatchObject({ children: [{ type: 'conditional' }] })
  })
})
