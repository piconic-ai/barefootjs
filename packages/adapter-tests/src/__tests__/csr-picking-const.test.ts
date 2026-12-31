import { expect, test } from 'bun:test'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { renderHonoComponent } from '@barefootjs/hono/test-render'
import { renderMountedCsrComponent } from '../csr-render'
import { compileFixtureJSX } from '../harness-program'

const component = (init: string, jsx: string) => `'use client'
export function C(props: { items: string[]; other: string }) {
  const found = ${init}
  return ${jsx}
}
`
const props = { items: ['a', 'b'], other: 'b' }
const visible = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/ (bf[\w-]*|data-key)="[^"]*"/g, '')

// A client-only mount renders from the CSR template, which must evaluate a
// picking call the way the server does rather than drop the attribute.
test.each([
  { init: "props.items.find(s => s !== 'b')", jsx: '<div><p title={found}>{found}</p></div>' },
  { init: "props.items.findIndex(s => s === 'b')", jsx: '<p title={found}>x</p>' },
  { init: "props.items.some(s => s === 'b')", jsx: '<p data-found={found}>x</p>' },
  { init: 'props.items.find(s => s !== props.other)', jsx: '<p className={found}>x</p>' },
  { init: "props.items.find(s => s !== 'b')", jsx: '<ul>{props.items.map(i => <li key={i} title={found}>{i}</li>)}</ul>' },
])('CSR mount matches Hono for $init in $jsx', async ({ init, jsx }) => {
  const source = component(init, jsx)
  const hono = await renderHonoComponent({ source, props, adapter: new HonoAdapter() })
  const mounted = await renderMountedCsrComponent({ source, props })
  expect(visible(mounted)).toBe(visible(hono))
})

// A picking call the template may not evaluate stays init-only, silently: it
// must not turn into a diagnostic on a component that compiled before.
test.each([
  { name: 'filtered local receiver', init: "values.find(s => s === 'a')", pre: "const values = props.items.filter(s => s !== 'b')" },
  { name: 'literal local receiver', init: "values.find(s => s === 'a')", pre: "const values = ['a', 'b']" },
  { name: 'local helper in the predicate', init: 'props.items.find(s => isOk(s))', pre: "const isOk = (s: string) => s !== 'b'" },
  { name: 'local helper function in the predicate', init: 'props.items.some(s => isOk(s))', pre: "function isOk(s: string) { return s !== 'b' }" },
  { name: 'local const in the predicate', init: 'props.items.find(s => s === wanted)', pre: 'const wanted = props.other.trim()' },
])('compiles without diagnostics: $name', ({ init, pre }) => {
  const source = component(init, '<p title={found}>x</p>').replace('const found', `${pre}\n  const found`)
  const result = compileFixtureJSX(source, 'C.tsx', { adapter: new HonoAdapter() })
  expect(result.errors).toEqual([])
})
