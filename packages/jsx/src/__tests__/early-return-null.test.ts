import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { jsxToIR } from '../jsx-to-ir'
import type { IRNode } from '../types'

/** The returns of a component as `[condition, what it renders]`, in order. */
function returns(body: string): [string, string][] {
  const source = `export function A(props: { n: number }) { ${body} }`
  let node: IRNode | null = jsxToIR(analyzeComponent(source, 'A.tsx'))
  const out: [string, string][] = []
  const label = (n: IRNode | null): string =>
    !n ? 'nothing' : n.type === 'element' ? n.tag : n.type === 'expression' ? n.expr : n.type
  while (node?.type === 'if-statement') {
    out.push([node.condition, label(node.consequent)])
    node = node.alternate
  }
  out.push(['else', label(node)])
  return out
}

describe('component-level `return null` guards', () => {
  test('a guard renders nothing', () => {
    expect(returns('if (!props.n) return null; return <div/>')).toEqual([
      ['!props.n', 'null'],
      ['else', 'div'],
    ])
  })

  test('a block guard keeps its place in a chain', () => {
    expect(returns('if (props.n > 2) return <b/>; if (!props.n) { return null } return <div/>')).toEqual([
      ['props.n > 2', 'b'],
      ['!props.n', 'null'],
      ['else', 'div'],
    ])
  })

  test('a guard with a side effect stays a statement', () => {
    expect(returns('if (!props.n) { console.log(1); return null } return <div/>')).toEqual([
      ['else', 'div'],
    ])
  })

  test.each(['!label', 'props.children', '!props.items.some(Boolean)', 'table[props.n]'])(
    'a guard on `%s` stays a statement',
    condition => {
      const source = `export function A(props: { n: number }) { const label = table[props.n]; if (${condition}) return null; return <div/> }`
      expect(analyzeComponent(source, 'A.tsx').conditionalReturns).toEqual([])
    },
  )

  test.each(['props.n ? <b/> : <i/>', '<><b/></>', '<Card/>', '<X.Provider value={1}><b/></X.Provider>'])('a guard before `return %s` stays a statement', final => {
    const source = `export function A(props: { n: number }) { if (!props.n) return null; return ${final} }`
    expect(analyzeComponent(source, 'A.tsx').conditionalReturns).toEqual([])
  })
})
