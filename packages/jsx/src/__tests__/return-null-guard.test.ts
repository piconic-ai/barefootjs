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
import { createContext } from '@barefootjs/client'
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
  return <div><Ctx.Provider value="x"><Child /></Ctx.Provider></div>`],
  ])('%s leaves the root as it was', (_name, body) => {
    expect(ir(body)).not.toMatchObject({ children: [{ type: 'conditional' }] })
  })
})
