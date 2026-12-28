/**
 * A child component rendered per `Object.entries(record).map(([k, v]) => …)`
 * row: `New<Name>Props` builds the typed rows field from the map, in sorted
 * key order, array-index keys first.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { renderGoTemplateComponent } from '../test-render'

const item = `export function Item({ label, value }: { label: string; value: string }) {
  return <li data-label={label}>{value}</li>
}`
const parent = (signature: string, body: string) => `${item}
export function Rows(${signature}) {
  return <ul>{${body}}</ul>
}`
const rows = 'Object.entries(o).map(([k, v]) => <Item key={k} label={k} value={v} />)'

async function render(source: string, props: Record<string, unknown>): Promise<string[]> {
  const html = await renderGoTemplateComponent({ adapter: new GoTemplateAdapter(), source, componentName: 'Rows', props })
  return [...html.matchAll(/<li data-label="([^"]*)"[^>]*?data-key="([^"]*)"[^>]*>(?:<!--[^>]*-->)*([^<]*)/g)]
    .map(m => `${m[2]}/${m[1]}/${m[3]}`)
}

function types(source: string): string {
  const result = compileJSX(source, 'Rows.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  return result.files.filter(f => f.type === 'types').map(f => f.content).join('\n')
}

describe('component rows over Object.entries', () => {
  test.each([
    ['a destructured prop', '{ o }: { o: Record<string, string> }', rows],
    ['a props object member', 'props: { o: Record<string, string> }', rows.replace('entries(o)', 'entries(props.o)')],
  ])('renders one row per entry of %s', async (_name, signature, body) => {
    expect(await render(parent(signature, body), { o: { b: '2', a: '1' } })).toEqual(['a/a/1', 'b/b/2'])
  })

  test('orders array-index keys first, by number, as JS does', async () => {
    const source = parent('{ o }: { o: Record<string, string> }', rows)
    expect(await render(source, { o: { '10': 'x', '2': 'y', a: 'z' } })).toEqual(['2/2/y', '10/10/x', 'a/a/z'])
  })

  test('builds rows for a child whose rows local is `entries`', async () => {
    const source = `${item.replace('function Item', 'function Entrie')}
export function Rows({ o }: { o: Record<string, string> }) {
  return <ul>{Object.entries(o).map(([k, v]) => <Entrie key={k} label={k} value={v} />)}</ul>
}`
    expect(await render(source, { o: { a: '1' } })).toEqual(['a/a/1'])
  })

  test('renders no rows for an empty map', async () => {
    expect(await render(parent('{ o }: { o: Record<string, string> }', rows), { o: {} })).toEqual([])
  })

  test('passes number and boolean values to fields of that type', async () => {
    const source = `export function Item({ label, n, on }: { label: string; n: number; on: boolean }) {
  return <li data-label={label}>{on ? n : 0}</li>
}
export function Rows({ counts, flags }: { counts: Record<string, number>; flags: Record<string, boolean> }) {
  return <ul>
    {Object.entries(counts).map(([k, v]) => <Item key={k} label={k} n={v} on={true} />)}
    {Object.entries(flags).map(([k, v]) => <Item key={k} label={k} n={7} on={v} />)}
  </ul>
}`
    const html = await renderGoTemplateComponent({
      adapter: new GoTemplateAdapter(), source, componentName: 'Rows',
      props: { counts: { a: 3 }, flags: { x: true, y: false } },
    })
    const text = html.replace(/<!--[^>]*-->/g, '')
    expect([...text.matchAll(/data-label="(\w)"[^>]*>(\d+)</g)].map(m => `${m[1]}=${m[2]}`)).toEqual(['a=3', 'x=7', 'y=0'])
  })

  test('keeps the caller-supplied rows field, which wins over the map', () => {
    const go = types(parent('{ o }: { o: Record<string, string> }', rows))
    expect(go).toContain('Items []ItemInput')
    expect(go).toContain('if in.Items == nil {')
    expect(go).toContain('bf.MapEntries[string](in.O)')
  })

  test.each([
    ['a computed prop', 'Object.entries(o).map(([k, v]) => <Item key={k} label={k.toUpperCase()} value={v} />)'],
    ['a filtered loop', 'Object.entries(o).filter(([k]) => k !== "a").map(([k, v]) => <Item key={k} label={k} value={v} />)'],
  ])('leaves %s on the caller-supplied rows', (_name, body) => {
    const result = compileJSX(parent('{ o }: { o: Record<string, string> }', body), 'Rows.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.files.map(f => f.content).join('\n')).not.toContain('bf.MapEntries')
  })

  test('leaves a value type the child field does not hold on the caller-supplied rows', () => {
    const source = parent('{ o }: { o: Record<string, number> }', rows)
    expect(types(source)).not.toContain('bf.MapEntries')
  })
})

describe('component rows over Object.values / Object.keys', () => {
  const values = 'Object.values(o).map(v => <Item key={v} label={v} value={v} />)'
  const keys = 'Object.keys(o).map(k => <Item key={k} label={k} value={k} />)'
  const signature = '{ o }: { o: Record<string, string> }'

  test.each([
    ['values of a destructured prop', signature, values, ['1/1/1', '2/2/2']],
    ['values of a props object member', 'props: { o: Record<string, string> }', values.replace('values(o)', 'values(props.o)'), ['1/1/1', '2/2/2']],
    ['keys of a destructured prop', signature, keys, ['a/a/a', 'b/b/b']],
    ['keys of a props object member', 'props: { o: Record<string, string> }', keys.replace('keys(o)', 'keys(props.o)'), ['a/a/a', 'b/b/b']],
  ])('renders one row per %s', async (_name, sig, body, expected) => {
    expect(await render(parent(sig, body), { o: { a: '1', b: '2' } })).toEqual(expected)
  })

  test.each([
    ['values', values, ['y/y/y', 'x/x/x', 'z/z/z']],
    ['keys', keys, ['2/2/2', '10/10/10', 'a/a/a']],
  ])('orders the %s of array-index keys first, by number, as JS does', async (_name, body, expected) => {
    expect(await render(parent(signature, body), { o: { '10': 'x', '2': 'y', a: 'z' } })).toEqual(expected)
  })

  test('renders keys whatever the values are, including null', async () => {
    const source = parent('{ o }: { o: Record<string, { n: string } | null> }', keys)
    expect(await render(source, { o: { a: null, b: { n: 'x' } } })).toEqual(['a/a/a', 'b/b/b'])
  })

  test('passes number values to a number field', async () => {
    const source = `export function Item({ n }: { n: number }) {
  return <li>{n}</li>
}
export function Rows({ o }: { o: Record<string, number> }) {
  return <ul>{Object.values(o).map(v => <Item key={v} n={v} />)}</ul>
}`
    const html = await renderGoTemplateComponent({
      adapter: new GoTemplateAdapter(), source, componentName: 'Rows', props: { o: { a: 3, b: 4 } },
    })
    const text = html.replace(/<!--[^>]*-->/g, '')
    expect([...text.matchAll(/data-key="(\d)"[^>]*>(\d)</g)].map(m => `${m[1]}=${m[2]}`)).toEqual(['3=3', '4=4'])
  })

  test.each([
    ['a second callback param over values', 'Object.values(o).map((v, i) => <Item key={v} label={v} value={v} />)'],
    ['a second callback param over keys', 'Object.keys(o).map((k, i) => <Item key={k} label={k} value={k} />)'],
    ['a computed prop', 'Object.keys(o).map(k => <Item key={k} label={k.toUpperCase()} value={k} />)'],
    ['a filtered loop', 'Object.values(o).filter(v => v !== "a").map(v => <Item key={v} label={v} value={v} />)'],
  ])('leaves %s on the caller-supplied rows', (_name, body) => {
    const result = compileJSX(parent(signature, body), 'Rows.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.files.map(f => f.content).join('\n')).not.toContain('bf.MapEntries')
  })
})
