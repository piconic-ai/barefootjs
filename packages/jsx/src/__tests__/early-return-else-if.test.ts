import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { jsxToIR } from '../jsx-to-ir'
import type { IRNode } from '../types'

/** The returns of a component as `[condition, tag]`, in order. */
function returns(body: string): [string, string][] {
  const source = `export function A(props: { n: number }) { ${body} }`
  let node: IRNode | null = jsxToIR(analyzeComponent(source, 'A.tsx'))
  const out: [string, string][] = []
  const tag = (n: IRNode | null): string => (n?.type === 'element' ? n.tag : String(n?.type))
  while (node?.type === 'if-statement') {
    out.push([node.condition, tag(node.consequent)])
    node = node.alternate
  }
  out.push(['else', tag(node)])
  return out
}

describe('component-level `else if` returns', () => {
  test('every link keeps its branch', () => {
    expect(
      returns('if (props.n > 4) { return <a/> } else if (props.n > 2) { return <b/> } else if (props.n > 0) return <i/>; return <p/>'),
    ).toEqual([
      ['props.n > 4', 'a'],
      ['props.n > 2', 'b'],
      ['props.n > 0', 'i'],
      ['else', 'p'],
    ])
  })

  test('the walk stops at a link that does not return JSX', () => {
    expect(
      returns('if (props.n > 4) return <a/>; else if (props.n > 2) console.log(1); else if (props.n > 0) return <i/>; return <p/>'),
    ).toEqual([
      ['props.n > 4', 'a'],
      ['else', 'p'],
    ])
  })
})
