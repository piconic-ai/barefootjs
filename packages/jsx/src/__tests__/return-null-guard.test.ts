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
export function G(props: { a?: boolean; b?: string; children?: unknown }) {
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
  if (props.b === 'off') { return null }
  return <div />`)).toMatchObject({ children: [{ condition: `(props.a) || (props.b === 'off')` }] })
  })

  test.each([
    'props.a', '!props.a && props.b === "off"', 'props.user?.name', 'props.n > 0', '!on()', 'from()',
  ])('a condition that reads anywhere is lowered: %s', (condition) => {
    expect(ir(`const [on] = createSignal(false)
  const [from] = createSignal(props.a)
  if (${condition}) return null
  return <div />`)).toMatchObject({ children: [{ type: 'conditional' }] })
  })

  test.each([
    'window.innerWidth < 600', '!localStorage.getItem("k")', '!props.user.name', 'Math.random()',
    '!local', '!wide()', 'typeof document', '!Array.isArray(props.a)',
  ])('a condition the server could fail to evaluate is left ignored: %s', (condition) => {
    expect(ir(`const local = props.b
  const [wide] = createSignal(window.innerWidth > 0)
  if (${condition}) return null
  return <div />`)).not.toMatchObject({ children: [{ type: 'conditional' }] })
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
