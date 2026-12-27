/**
 * A fixed-shape object is a Go struct, which `{{range}}` can't iterate:
 * `Object.entries/keys/values` over one is refused. Shapes Go holds as a map or
 * `interface{}` render, and so do the workarounds.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { renderGoTemplateComponent } from '../test-render'

const row = `export function Row({ label }: { label: string }) { return <li>{label}</li> }`

const methods: [string, string][] = [
  ['entries', 'map(([k, v]) => <li key={k}>{k}</li>)'],
  ['keys', 'map(k => <li key={k}>{k}</li>)'],
  ['values', 'map(v => <li key={v}>{v}</li>)'],
  ['entries', 'map(([k, v]) => <Row key={k} label={k} />)'],
  ['keys', 'map(k => <Row key={k} label={k} />)'],
  ['values', 'map(v => <Row key={v} label={v} />)'],
]

function refusals(source: string): string[] {
  return compileJSX(source, 'Rows.tsx', { adapter: new GoTemplateAdapter() })
    .errors.filter(e => e.code === 'BF101' && e.message.includes('fixed shape'))
    .map(e => e.message)
}

describe('Object iteration over a fixed-shape object', () => {
  test.each([
    ['an anonymous type', '', '{ a: string; b: string }'],
    ['an interface', 'interface O { a: string; b: string }\n', 'O'],
    ['a type alias', 'type O = { a: string; b: string }\n', 'O'],
  ])('%s is refused for element and component rows', (_name, decl, type) => {
    for (const [method, body] of methods) {
      const source = `import { Row } from './row'\n${decl}export function Rows({ o }: { o: ${type} }) {
  return <ul>{Object.${method}(o).${body}}</ul>
}`
      expect(refusals(source)).toHaveLength(1)
    }
  })

  test.each([
    ['a props object member', 'export function Rows(props: { o: { a: string } }) { return <ul>{Object.keys(props.o).map(k => <li key={k}>{k}</li>)}</ul> }'],
    ['a nested object', 'export function Rows({ p }: { p: { o: { a: string } } }) { return <ul>{Object.keys(p.o).map(k => <li key={k}>{k}</li>)}</ul> }'],
    ['an optional nested object', 'export function Rows({ p }: { p: { o?: { a: string } } }) { return <ul>{Object.keys(p.o).map(k => <li key={k}>{k}</li>)}</ul> }'],
    ['a nested interface', 'type O = { a: string }\ninterface P { o: O }\nexport function Rows({ p }: { p: P }) { return <ul>{Object.keys(p.o).map(k => <li key={k}>{k}</li>)}</ul> }'],
    ['an optional nested alias', 'type O = { a: string }\ntype P = { o?: O }\nexport function Rows({ p }: { p: P }) { return <ul>{Object.keys(p.o).map(k => <li key={k}>{k}</li>)}</ul> }'],
  ])('%s is refused', (_name, source) => {
    expect(refusals(source)).toHaveLength(1)
  })

  test.each([
    ['a Record', '', 'Record<string, string>'],
    ['an index signature', 'type O = { [k: string]: string }\n', 'O'],
    ['an optional object', 'type O = { a: string }\n', 'O | undefined'],
    ['a nullable object', 'type O = { a: string }\n', 'O | null'],
  ])('%s is not refused', (_name, decl, type) => {
    const source = `${decl}export function Rows({ o }: { o: ${type} }) {
  return <ul>{Object.keys(o).map(k => <li key={k}>{k}</li>)}</ul>
}`
    expect(refusals(source)).toEqual([])
  })

  test.each([
    ['element rows', '<li key={k}>{k}</li>'],
    ['component rows', '<Row key={k} label={k} />'],
  ])('the workarounds render %s', async (_name, rowJsx) => {
    const run = (source: string) => renderGoTemplateComponent({
      adapter: new GoTemplateAdapter(), source, componentName: 'Rows', props: { o: { a: 'x' } }, components: { './row.tsx': row },
    })
    const record = `import { Row } from './row'\nexport function Rows({ o }: { o: Record<string, string> }) {
  return <ul>{Object.entries(o).map(([k, v]) => ${rowJsx})}</ul>
}`
    expect(await run(record)).toContain('data-key="a"')
    const client = `"use client"\nimport { Row } from './row'\nexport function Rows({ o }: { o: { a: string } }) {
  return <ul>{/* @client */ Object.entries(o).map(([k, v]) => ${rowJsx})}</ul>
}`
    expect(await run(client)).toContain('<!--bf-loop:l0--><!--bf-/loop:l0-->')
  })
})
