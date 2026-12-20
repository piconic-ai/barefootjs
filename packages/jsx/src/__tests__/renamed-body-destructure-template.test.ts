/**
 * The client template reads a renamed body destructure binding that holds
 * its prop (`const { b: local = d } = props`) as that prop with its default,
 * like the parameter form (#3579). A normalized straight-line write
 * contributes its derived value to both the text and attribute paths.
 * A write the compiler cannot normalize keeps the binding local: the
 * client template leaves its slot empty and defers a child that receives
 * it. Server reads of these unrepresented writes still receive BF101.
 */

import { describe, test, expect } from 'bun:test'
import { compileJSX } from '../compiler'
import { TestAdapter } from '../adapters/test-adapter'

const adapter = new TestAdapter()
const transpiler = new Bun.Transpiler({ loader: 'js' })

const CHILD = 'function Child(props: { xs: string[] }) { return <i>{props.xs.length}</i> }'

/**
 * The `template: (_p) => …` lambda the client registers for `C`. With
 * `refused`, the compile must report exactly the statement-write BF101.
 */
function templateOf(body: string, jsx: string, propsType = '{ b?: string[] | null }', refused = false): string {
  const source = `
    'use client'
    ${CHILD}
    export function C(props: ${propsType}) {
      ${body}
      return ${jsx}
    }
  `
  const result = compileJSX(source, 'C.tsx', { adapter })
  const errors = result.errors.filter(e => e.severity === 'error')
  if (refused) {
    expect(errors.map(e => e.code)).toEqual(['BF101'])
    expect(errors[0]!.message).toContain("is written by a statement in the component body")
  } else {
    expect(errors).toHaveLength(0)
  }
  const js = result.files.find(f => f.type === 'clientJs')!.content
  expect(() => transpiler.transformSync(js)).not.toThrow()
  const line = js.split('\n').find(l => l.includes("hydrate('C'") && l.includes('template: (_p) =>'))
  expect(line).toBeDefined()
  return line!
}

describe('renamed body destructure binding in the client template (#3579)', () => {
  test('a default holding a callback reads the prop with its default', () => {
    const t = templateOf("const { b: local = ['y', ''].filter((x) => x !== '') } = props", '<p>{local.length}</p>')
    expect(t).toContain("_p.b === undefined ? (['y', ''].filter((x) => x !== '')) : _p.b")
    expect(t).not.toContain("${''}")
  })

  test('a child prop holding it renders the child in place', () => {
    const t = templateOf("const { b: local = ['y', ''].filter((x) => x !== '') } = props", '<p><Child xs={local} /></p>')
    expect(t).toContain("renderChild('Child")
    expect(t).not.toContain('data-bf-ph')
  })

  test('a reassigned renamed binding is refused and keeps the child deferred', () => {
    const t = templateOf("let { b: local = null } = props\n      local = ['changed']", '<p><Child xs={local} /></p>', '{ b?: string[] | null }', true)
    expect(t).toContain('data-bf-ph')
    expect(t).not.toContain('_p.b === undefined ? ')
  })

  test('a straight-line reassignment contributes its updated value to text and attributes', () => {
    const t = templateOf("let { b: local = 'x' } = props\n      local = local + '!'", '<p data-v={local}>{local}</p>', '{ b?: string }')
    expect(t).toContain("escapeAttr(((_p.b ?? 'x') + '!'))")
    expect(t).toContain("escapeTextOrMarkup(((_p.b ?? 'x') + '!'))")
    expect(t).not.toContain('_p.local')
  })

  test('a conditional reassignment of a destructured binding is refused, and not read as the prop', () => {
    const t = templateOf("let { b: local = 'x' } = props\n      if (!local) local = 'y'", '<p>{local}</p>', '{ b?: string }', true)
    expect(t).not.toContain('_p.b === undefined ? ')
  })

  test('a reassigned un-renamed binding is refused and keeps the child deferred', () => {
    const t = templateOf("let { b = null } = props\n      b = ['changed']", '<p><Child xs={b} /></p>', '{ b?: string[] | null }', true)
    expect(t).toContain('data-bf-ph')
    expect(t).not.toContain('_p.b === undefined ? ')
  })

  test('an un-renamed binding with a callback default renders the child in place', () => {
    const t = templateOf("const { b = ['y', ''].filter((x) => x !== '') } = props", '<p><Child xs={b} /></p>')
    expect(t).toContain("renderChild('Child")
  })

  test('a value mutated in place is refused, and not read as the prop', () => {
    const t = templateOf("const { b: local = ['x'] } = props\n      local.push('y')", '<p>{local.length}</p>', '{ b?: string[] }', true)
    expect(t).not.toContain('_p.b === undefined ? ')
  })
})
