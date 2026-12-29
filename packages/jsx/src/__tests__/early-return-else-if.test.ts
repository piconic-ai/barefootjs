import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'

/** The conditions recorded as return branches, in order. */
function conditions(body: string, params = 'props: P'): string[] {
  const source = `'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function A(${params}) {
  const [count] = createSignal(0)
  const double = createMemo(() => count() * 2)
  const label = 'x'
  ${body}
}`
  return analyzeComponent(source, 'A.tsx').conditionalReturns.map(r => r.condition.getText())
}

const FIRST = 'props.n > 4'
const chain = ({ first = FIRST, second = 'props.n > 2', then = 'return <a/>', branch = 'return <b/>', final = 'return <p/>' }) =>
  `if (${first}) { ${then} } else if (${second}) { ${branch} } ${final}`

describe('component-level `else if` returns', () => {
  test('every link of a plain chain keeps its branch', () => {
    expect(
      conditions(`if (props.n > 4) return <a/>; else if (props.s === 'x' || props.n === 3) return <b title={props.s}>{count()}</b>; else if (props.n > 1) return <i>{props.n}</i>; return <p/>`),
    ).toEqual(['props.n > 4', "props.s === 'x' || props.n === 3", 'props.n > 1'])
  })

  test('destructured props work the same way', () => {
    expect(conditions(chain({ first: 'n > 4', second: 'n > 2', branch: 'return <b>{n}</b>' }), '{ n }: P'))
      .toEqual(['n > 4', 'n > 2'])
  })

  // Each of these keeps only the outer `if`, as before `else if` was recorded.
  test.each<[string, Parameters<typeof chain>[0]]>([
    ['a reactive first condition', { first: 'count() > 4' }],
    ['a memo first condition', { first: 'double() > 4' }],
    ['a reactive else-if condition', { second: 'count() > 2' }],
    ['an empty-string comparison', { second: "props.s === ''" }],
    ['a zero comparison', { second: 'props.n === 0' }],
    ['a false comparison', { second: 'props.on === false' }],
    ['a falsy literal on the left', { second: "'' === props.s" }],
    ['a falsy first condition', { first: "props.s === ''" }],
    ['a less-than comparison', { second: 'props.n < 2' }],
    ['a relational comparison with the literal on the left', { second: '2 > props.n' }],
    ['a truthiness condition', { second: 'props.on' }],
    ['a method-call condition', { second: "props.s.startsWith('a')" }],
    ['a nested-property condition', { second: 'props.user.age > 2' }],
    ['a local-const condition', { second: "label === 'x'" }],
    ['a branch-local const', { branch: 'const x = 1; return <b>{x}</b>' }],
    ['a branch-local signal', { branch: 'const [v] = createSignal(1); return <b>{v()}</b>' }],
    ['a branch-local memo', { branch: 'const m = createMemo(() => 1); return <b>{m()}</b>' }],
    ['a local const in the first block', { then: 'const x = 1; return <a>{x}</a>' }],
    ['a nested property in the branch', { branch: 'return <b>{props.user.name}</b>' }],
    ['a component-level const in the branch', { branch: 'return <b>{label}</b>' }],
    ['a memo call in the branch', { branch: 'return <b>{double()}</b>' }],
    ['a method call in the branch', { branch: 'return <b>{props.s.trim()}</b>' }],
    ['a handler in the branch', { branch: 'return <b onClick={() => {}}/>' }],
    ['a spread in the branch', { branch: 'return <b {...props}/>' }],
    ['a child component in the branch', { branch: 'return <b><Card/></b>' }],
    ['a component root', { branch: 'return <Card/>' }],
    ['a provider root', { branch: 'return <X.Provider value={1}><b/></X.Provider>' }],
    ['a fragment root', { branch: 'return <><b/></>' }],
    ['a fragment final return', { final: 'return <><p/></>' }],
    ['a component final return', { final: 'return <Card/>' }],
    ['a ternary final return', { final: 'return props.on ? <p/> : <i/>' }],
    ['a closing else', { branch: 'return <b/> } else { return <i/>' }],
    ['a `return null` link', { branch: 'return null' }],
  ])('%s', (_name, parts) => {
    expect(conditions(chain(parts))).toEqual([parts.first ?? FIRST])
  })
})
