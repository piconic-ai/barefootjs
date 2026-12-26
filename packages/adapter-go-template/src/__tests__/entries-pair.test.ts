/**
 * An `entries()` row bound to one name (`pair => pair[0]`) has no template
 * spelling: the template loop binds the key and the value separately, so the
 * name would read the value. It is refused with the rewrite that works.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter'

function codes(body: string): string[] {
  const source = `export function Rows({ o, items }: { o: Record<string, string>; items: string[] }) {
  return <ul>{${body}}</ul>
}`
  return compileJSX(source, 'Rows.tsx', { adapter: new GoTemplateAdapter() }).errors.map(e => e.code)
}

describe('entries() row bound to one name', () => {
  test.each([
    ['object, text', 'Object.entries(o).map(pair => <li key={pair[0]}>{pair[1]}</li>)'],
    ['object, attribute', 'Object.entries(o).map(pair => <li key="a" title={pair[0]}>x</li>)'],
    ['object, condition', 'Object.entries(o).map(pair => <li key="a">{pair[1] ? "y" : "n"}</li>)'],
    ['spread', 'Object.entries(o).map(pair => <li key="a">{[...pair].join("")}</li>)'],
    ['array', 'items.entries().map(pair => <li key={pair[0]}>{pair[1]}</li>)'],
  ])('refuses %s', (_name, body) => {
    expect(codes(body)).toContain('BF104')
  })

  test.each([
    ['destructured pair', 'Object.entries(o).map(([k, v]) => <li key={k}>{v}</li>)'],
    ['unread pair', 'Object.entries(o).map(pair => <li key="a">pair</li>)'],
    ['name inside a string', 'Object.entries(o).map(pair => <li key="a">{o.x ? "a pair" : "n"}</li>)'],
    ['name inside a template literal', 'Object.entries(o).map(pair => <li key="a" className={`my pair ${o.x}`}>x</li>)'],
    ['shadowed by a nested map', 'Object.entries(o).map(pair => <li key="a">{items.map(pair => <b key={pair}>{pair}</b>)}</li>)'],
    ['shadowed by a filter', 'Object.entries(o).map(pair => <li key="a">{items.filter(pair => pair !== "").join(",")}</li>)'],
  ])('accepts %s', (_name, body) => {
    expect(codes(body)).not.toContain('BF104')
  })
})
