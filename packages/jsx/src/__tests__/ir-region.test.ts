import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { jsxToIR } from '../jsx-to-ir'
import { compileJSX } from '../compiler'
import { HonoAdapter } from '../../../../packages/adapter-hono/src/adapter/hono-adapter'
import type { IRElement } from '../types'

const LAYOUT = `
  import { Region } from '@barefootjs/client'
  export function Layout({ title, children }) {
    return (
      <div>
        <h1>{title}</h1>
        <Region>{children}</Region>
      </div>
    )
  }
`

function regionEl(source: string, path: string): IRElement {
  const ir = jsxToIR(analyzeComponent(source, path))
  const root = ir as IRElement
  const region = root.children.find(
    (c): c is IRElement => c.type === 'element' && c.regionId !== undefined,
  )
  if (!region) throw new Error('no region element found')
  return region
}

function markedTemplate(source: string, path: string): string {
  const result = compileJSX(source, path, { adapter: new HonoAdapter() })
  expect(result.errors).toHaveLength(0)
  const marked = result.files.find(f => f.type === 'markedTemplate')
  if (!marked) throw new Error('no markedTemplate emitted')
  return marked.content
}

describe('<Region> page-lifecycle boundary', () => {
  test('lowers <Region>{children}</Region> to a div carrying a regionId', () => {
    const region = regionEl(LAYOUT, 'Layout.tsx')
    expect(region.tag).toBe('div')
    expect(region.regionId).toMatch(/^[0-9a-f]{8}:0$/)
    // The children passed to the region are preserved inside it.
    expect(region.children.length).toBeGreaterThan(0)
  })

  test('assigns sequential structural indices within a file', () => {
    const source = `
      import { Region } from '@barefootjs/client'
      export function Split() {
        return (
          <div>
            <Region><aside /></Region>
            <Region><main /></Region>
          </div>
        )
      }
    `
    const ir = jsxToIR(analyzeComponent(source, 'Split.tsx')) as IRElement
    const ids = ir.children
      .filter((c): c is IRElement => c.type === 'element' && c.regionId !== undefined)
      .map(c => c.regionId)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toMatch(/:0$/)
    expect(ids[1]).toMatch(/:1$/)
  })

  test('Hono adapter emits bf-region on the boundary element', () => {
    expect(markedTemplate(LAYOUT, 'Layout.tsx')).toMatch(/bf-region="[0-9a-f]{8}:0"/)
  })

  test('region id is deterministic across compiles (not per-run random)', () => {
    // The load-bearing requirement: a layout compiled twice — as it would be
    // when two different pages each compose it — must emit the *same* id, so
    // the client router can match the same region across page documents.
    const a = regionEl(LAYOUT, '/app/shell.tsx').regionId
    const b = regionEl(LAYOUT, '/app/shell.tsx').regionId
    expect(a).toBe(b)
  })

  test('region id differs across layout files (cross-file uniqueness)', () => {
    const a = regionEl(LAYOUT, '/app/shell-a.tsx').regionId
    const b = regionEl(LAYOUT, '/app/shell-b.tsx').regionId
    expect(a).not.toBe(b)
  })
})

function compileShell(body: string, path = 'Shell.tsx') {
  const source = `import { Region } from '@barefootjs/client'\nexport function Shell(props: { children?: unknown }) {\n  return ${body}\n}`
  const result = compileJSX(source, path, { adapter: new HonoAdapter() })
  const template = result.files.find(f => f.type === 'markedTemplate')?.content ?? ''
  return { errors: result.errors, template }
}

describe('<Region> id and asChild', () => {
  test('an explicit literal id is used', () => {
    const { errors, template } = compileShell('<div><Region id="nav">{props.children}</Region></div>')
    expect(errors).toHaveLength(0)
    expect(template).toContain('bf-region="nav"')
  })

  test('an explicit id leaves the other regions\' derived indices where they were', () => {
    const { errors, template } = compileShell('<div><Region id="nav"><aside /></Region><Region><main /></Region></div>')
    expect(errors).toHaveLength(0)
    expect(template).toMatch(/bf-region="[0-9a-f]{8}:1"/)
  })

  test('asChild marks the single element child, with no wrapper div', () => {
    const { errors, template } = compileShell('<div><Region asChild><aside className="side">{props.children}</aside></Region></div>')
    expect(errors).toHaveLength(0)
    expect(template).toMatch(/<aside className="side"[^>]*bf-region="[0-9a-f]{8}:0"/)
    expect(template).not.toMatch(/<div[^>]*bf-region/)
  })

  test('asChild with id, as the component root and nested', () => {
    const root = compileShell('<Region id="main" asChild><main>{props.children}</main></Region>')
    expect(root.errors).toHaveLength(0)
    expect(root.template).toMatch(/<main[^>]*bf-region="main"/)
    const nested = compileShell('<div><Region id="o" asChild><main><Region id="i" asChild><section>{props.children}</section></Region></main></Region></div>')
    expect(nested.errors).toHaveLength(0)
    expect(nested.template).toMatch(/<main[^>]*bf-region="o"/)
    expect(nested.template).toMatch(/<section[^>]*bf-region="i"/)
  })

  test('two exports of one file share the region ids: derived indices continue, a duplicate id is BF028', () => {
    const source = `import { Region } from '@barefootjs/client'
export function A(props: { children?: unknown }) { return <div><Region>{props.children}</Region></div> }
export function B(props: { children?: unknown }) { return <div><Region>{props.children}</Region><Region id="nav"><p /></Region></div> }
export function C(props: { children?: unknown }) { return <div><Region id="nav"><p /></Region></div> }`
    const result = compileJSX(source, 'Shells.tsx', { adapter: new HonoAdapter() })
    const bf028 = result.errors.filter(e => e.code === 'BF028')
    expect(bf028).toHaveLength(1)
    expect(bf028[0].message).toMatch(/id "nav"/)
    const all = result.files.filter(f => f.type === 'markedTemplate').map(f => f.content).join('\n')
    expect(all).toMatch(/bf-region="[0-9a-f]{8}:0"/)
    expect(all).toMatch(/bf-region="[0-9a-f]{8}:1"/)
  })

  test('asChild={false} keeps the wrapper div', () => {
    const { errors, template } = compileShell('<div><Region asChild={false}><aside /></Region></div>')
    expect(errors).toHaveLength(0)
    // What renders inside the region is wrapped in the unit it opens (scope ids).
    expect(template).toMatch(/<div[^>]*bf-region="[0-9a-f]{8}:0"><BfUnit unit=\{bfRegionUnit\("[0-9a-f]{8}:0"\)\}><aside/)
  })

  const refused: Array<[string, string, RegExp]> = [
    ['a non-literal id', '<div><Region id={props.x as string}><p /></Region></div>', /string literal/],
    ['an id an attribute cannot hold verbatim', '<div><Region id={\'a"b\'}><p /></Region></div>', /may only contain/],
    ['an unknown prop', '<div><Region className="x"><p /></Region></div>', /"className"/],
    ['a spread', '<div><Region {...props}><p /></Region></div>', /spread/],
    ['a non-literal asChild', '<div><Region asChild={!!props.children}><p /></Region></div>', /literal true or false/],
    ['two regions with one id', '<div><Region id="x"><p /></Region><Region id="x"><p /></Region></div>', /id "x"/],
    ['asChild with two children', '<div><Region asChild><p /><p /></Region></div>', /exactly one HTML element child/],
    ['asChild with a component child', '<div><Region asChild><Shell /></Region></div>', /exactly one HTML element child/],
    ['asChild with an expression child', '<div><Region asChild>{props.children}</Region></div>', /exactly one HTML element child/],
    ['asChild with text', '<div><Region asChild>hi</Region></div>', /exactly one HTML element child/],
    ['asChild with rendered whitespace beside the element', '<div><Region asChild>&nbsp;<aside /></Region></div>', /exactly one HTML element child/],
    ['asChild with an explicit space beside the element', "<div><Region asChild>{' '}<aside /></Region></div>", /exactly one HTML element child/],
    ['asChild on a region child', '<div><Region asChild><Region><p /></Region></Region></div>', /exactly one HTML element child/],
    ['self-closing asChild', '<div><Region asChild /></div>', /exactly one HTML element child/],
  ]
  for (const [name, body, message] of refused) {
    test(`refuses ${name} with BF028`, () => {
      const { errors } = compileShell(body)
      const bf028 = errors.filter(e => e.code === 'BF028')
      expect(bf028).toHaveLength(1)
      expect(bf028[0].message).toMatch(message)
    })
  }
})
