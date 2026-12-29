import { describe, test, expect } from 'bun:test'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'

const adapter = new TestAdapter()

function compile(body: string, directive = "'use client'\n") {
  const state = directive
    ? "import { createSignal } from '@barefootjs/client'\n"
    : ''
  const source = `${directive}${state}export function A(props: P) {
  ${directive ? 'const [count] = createSignal(0)' : ''}
  ${body}
}`
  return compileJSX(source, 'A.tsx', { adapter })
}

const emitted = (result: ReturnType<typeof compile>) =>
  result.files.filter(f => f.type !== 'ir').map(f => ({ type: f.type, content: f.content }))

describe('a component that ends in `if / else`', () => {
  // [name, closing-else form, the same component with its last return after the `if`]
  const equivalent: Array<[string, string, string]> = [
    ['blocks', 'if (props.a) { return <p/> } else { return <div/> }', 'if (props.a) { return <p/> } return <div/>'],
    ['bare statements', 'if (props.a) return <p/>; else return <div/>', 'if (props.a) return <p/>; return <div/>'],
    ['parenthesized markup', 'if (props.a) { return (<p>{props.n}</p>) } else { return (<div>{props.n}</div>) }', 'if (props.a) { return (<p>{props.n}</p>) } return (<div>{props.n}</div>)'],
    ['a signal condition', 'if (count() > 0) { return <p>{count()}</p> } else { return <div>{count()}</div> }', 'if (count() > 0) { return <p>{count()}</p> } return <div>{count()}</div>'],
    ['a local const in the first block', 'if (props.a) { const x = props.n; return <p>{x}</p> } else { return <div/> }', 'if (props.a) { const x = props.n; return <p>{x}</p> } return <div/>'],
    ['a `return null` else', 'if (props.a) { return <p/> } else { return null }', 'if (props.a) { return <p/> } return null'],
    ['an `else if` chain', 'if (props.n > 4) { return <a/> } else if (props.n > 2) { return <b/> } else { return <p/> }', 'if (props.n > 4) { return <a/> } else if (props.n > 2) { return <b/> } return <p/>'],
    ['after a guard', 'if (props.b) return <i/>; if (props.a) return <p/>; else return <div/>', 'if (props.b) return <i/>; if (props.a) return <p/>; return <div/>'],
  ]

  test.each(equivalent)('%s compiles like the return placed after the `if`', (_name, closing, after) => {
    for (const directive of ["'use client'\n", '']) {
      if (!directive && closing.includes('count()')) continue
      const actual = compile(closing, directive)
      const expected = compile(after, directive)
      expect(actual.errors).toEqual([])
      expect(expected.errors).toEqual([])
      expect(emitted(expected).length).toBeGreaterThan(0)
      expect(emitted(actual)).toEqual(emitted(expected))
    }
  })

  test.each<[string, string]>([
    ['a statement in the else block', 'if (props.a) { return <p/> } else { console.log(1); return <div/> }'],
    ['a const in the else block', 'if (props.a) { return <p/> } else { const x = 1; return <div>{x}</div> }'],
    ['a statement in the first block', 'if (props.a) { console.log(1); return <p/> } else { return <div/> }'],
    ['an `else if` branch that would be dropped', 'if (count() > 4) { return <a/> } else if (count() > 2) { return <b/> } else { return <p/> }'],
    ['a `return null` first block', 'if (props.a) { return null } else { return <div/> }'],
    ['no closing else after `else if`', 'if (props.a) { return <p/> } else if (props.b) { return <div/> }'],
    ['a nested `if` in the else block', 'if (props.a) { return <p/> } else { if (props.b) return <i/>; return <div/> }'],
  ])('%s is an error, not an empty output', (_name, body) => {
    const result = compile(body)
    expect(result.errors.map(e => e.code)).toEqual(['BF021'])
    expect(result.errors[0].suggestion?.message).toContain('one `return`')
  })

  test.each<[string, string, string]>([
    ['a local helper the file calls', '', 'F(props.n)'],
    ['an exported helper the file calls', 'export ', 'F(props.n)'],
    ['a local helper the file passes to a call', '', '[props.n].map(F)'],
  ])('%s is not compiled as a component', (_name, modifier, call) => {
    const result = compileJSX(`'use client'
${modifier}function F(n: number) {
  if (n > 1) { return <i/> } else { return <b/> }
}
export function A(props: { n: number }) {
  return <div>{${call}}</div>
}`, 'A.tsx', { adapter })
    expect(result.errors).toEqual([])
    expect(emitted(result).map(f => f.content).join('\n')).not.toMatch(/(function|hydrate\(')\s*F(__\w+)?\b/)
  })

  test.each<[string]>([['n: number'], ["n: 'a' | 'b'"], ['n: string[]'], ['n = 1']])(
    'an exported function taking `%s` rather than props is not compiled as a component',
    (param) => {
      const result = compileJSX(`'use client'
export function F(${param}) {
  if (n) { return <i/> } else { return <b/> }
}`, 'F.tsx', { adapter })
      expect(result.errors).toEqual([])
      expect(emitted(result)).toEqual([])
    },
  )

  test.each<[string, string]>([
    ['a `return null` guard', 'if (props.b) return null;'],
    ['a `switch` that returns', "switch (props.s) { case 'x': return <i/> }"],
    ['a nested guard', 'if (props.b) { if (props.c) return <i/>; return <b/> }'],
  ])('%s before the `if / else` is an error, as folding would drop it', (_name, guard) => {
    const result = compile(`${guard} if (props.a) { return <p/> } else { return <div/> }`)
    expect(result.errors.map(e => e.code)).toEqual(['BF021'])
    expect(result.errors[0].suggestion?.message).toContain('one `return`')
  })

  test.each<[string, string]>([
    ['`&&` in the else', 'if (props.a) { return <p/> } else return props.b && <b/>'],
    ['`.map()` in the else', 'if (props.a) { return <p/> } else return props.items.map(i => <b key={i}>{i}</b>)'],
    ['a ternary in the else', 'if (props.a) { return <p/> } else { return props.b ? <b/> : <i/> }'],
    ['a ternary in the first block', 'if (props.a) { return props.b ? <b/> : <i/> } else { return <p/> }'],
    ['`&&` in an earlier guard', 'if (props.b) return props.c && <i/>; if (props.a) { return <p/> } else { return <b/> }'],
    ['a string in the else', "if (props.a) { return <p/> } else { return 'x' }"],
    ['`return null` under a signal condition', 'if (count() > 0) { return <p/> } else { return null }'],
    ['`return null` under a local derived from a signal', 'const big = count() > 0; if (big) { return <p/> } else { return null }'],
    ['`return null` after a guard on a signal', 'if (count() > 0) return <i/>; if (props.a) { return <p/> } else { return null }'],
  ])('%s is an error', (_name, body) => {
    const result = compile(body)
    expect(result.errors.map(e => e.code)).toEqual(['BF021'])
    expect(result.errors[0].suggestion?.message).toContain('one `return`')
  })

  test.each<[string]>([['<><p/></>'], ['(<p/>)']])('a `%s` else is folded', (value) => {
    const result = compile(`if (props.a) { return <i/> } else { return ${value} }`)
    expect(result.errors.filter(e => e.code === 'BF021')).toEqual([])
  })
})
