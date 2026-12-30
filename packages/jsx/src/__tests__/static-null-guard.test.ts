/**
 * A static `if (c) return null` guard lowers to an `if-statement` with no
 * alternate, which renders an empty scope (spec/compiler.md "Empty scopes").
 * Other guard shapes compile as they did: the guard is ignored.
 */
import { describe, expect, test } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { compileJSX } from '../compiler'
import { jsxToIR } from '../jsx-to-ir'
import { TestAdapter } from '../adapters/test-adapter'

const ir = (body: string, params = 'props: { a?: boolean; b?: string; items?: string[] }') =>
  jsxToIR(analyzeComponent(`
'use client'
import { createSignal } from '@barefootjs/client'
export function G(${params}) {
  const [on] = createSignal(true)
  ${body}
}
`, 'G.tsx'))!

describe('static return-null guards', () => {
  test('one guard negates into an if-statement with no alternate', () => {
    const root = ir(`if (!props.a) return null
  return <div />`)
    expect(root).toMatchObject({ type: 'if-statement', condition: '!(!props.a)', alternate: null })
  })

  test('two guards join into one condition', () => {
    const root = ir(`if (!props.a) return null
  if (props.b === 'off') { return null }
  return <div />`)
    expect(root).toMatchObject({ type: 'if-statement', condition: `!(!props.a) && !(props.b === 'off')` })
  })

  test('the client template returns the sentinel when the guard is taken', () => {
    const result = compileJSX(`
'use client'
export function G({ a }: { a?: boolean }) {
  if (!a) return null
  return <div />
}
`, 'G.tsx', { adapter: new TestAdapter() })
    const clientJs = result.files.find(f => f.type === 'clientJs')!.content
    expect(clientJs).toContain('`<!--bf-empty-->`')
  })

  test.each([
    ['a signal condition', `if (!on()) return null
  return <div />`],
    ['a call', `if (!Array.isArray(props.items)) return null
  return <div />`],
    ['a nested member', `if (!props.items.length) return null
  return <div />`],
    ['a fragment final return', `if (!props.a) return null
  return <><div /></>`],
    ['a component final return', `if (!props.a) return null
  return <Child />`],
    ['another return', `if (!props.a) return null
  if (props.b) { switch (props.b) { case 'x': return null } }
  return <div />`],
  ])('%s leaves the guard ignored', (_name, body) => {
    expect(ir(body).type).not.toBe('if-statement')
  })
})
