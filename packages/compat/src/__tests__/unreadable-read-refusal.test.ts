/**
 * A read no template can compute is refused by one compiler check
 * (`checkUnreadableReads`, #4159), not by the node an adapter emits, so a
 * position that check misses renders empty without a diagnostic. Each read
 * site is pinned here on every template adapter, beside the reads that must
 * keep compiling.
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX, type TemplateAdapter } from '@barefootjs/jsx'
import { loadCompatAdapters } from '../adapter-registry'

const { loaded, skipped } = await loadCompatAdapters()
// Hono runs the component itself on the server, so it reads every value.
const adapters = loaded.filter(a => a.id !== 'hono')

const component = (body: string, jsx: string) => `
'use client'
import { createSignal, createMemo, createContext } from '@barefootjs/client'
const Ctx = createContext<any>(null)
function Unread(props: { items?: any; select?: any; n?: any }) { return <i>c</i> }
function Reader(props: { n?: any }) { return <i>{props.n}</i> }
export function C(props: { rows: string[] }) {
  const api = { get size() { return props.rows.length }, count() { return props.rows.length }, pick() {}, open: false }
  const joined = props.rows.map(([first]) => first).join('')
  const acts = props.rows.map(row => () => row)
  const rows = props.rows.map(row => ({ row, go: () => console.log(row) }))
  ${body}
  return ${jsx}
}
`

const errorsOf = (source: string, adapter: TemplateAdapter): string[] =>
  compileJSX(source, 'C.tsx', { adapter }).errors.filter(e => e.severity === 'error').map(e => `${e.code} ${e.message}`)

const refused: Array<[string, string, string]> = [
  ['text: a callback const', '', '<p>{joined}</p>'],
  ['text: a getter', '', '<p>{api.size}</p>'],
  ['text: a method call', '', '<p>{api.count()}</p>'],
  ['attribute', '', '<p title={joined}>x</p>'],
  ['attribute: a getter', '', '<p title={api.size}>x</p>'],
  ['style', '', '<p style={{ color: joined }}>x</p>'],
  ['class', '', '<p className={joined}>x</p>'],
  ['class: in a template literal', '', '<p className={`a ${api.size}`}>x</p>'],
  ['condition', '', '<p>{api.size > 0 ? <b>y</b> : null}</p>'],
  ['condition: a callback const', '', '<p>{joined ? <b>y</b> : null}</p>'],
  ['loop source', '', '<ul>{joined.split("").map(c => <li key={c}>{c}</li>)}</ul>'],
  ['loop source: the const itself', '', '<ul>{acts.map((a, i) => <li key={i}>x</li>)}</ul>'],
  ['loop row', '', '<ul>{props.rows.map(r => <li key={r}>{api.size}</li>)}</ul>'],
  ['child prop', '', '<div><Reader n={joined} /></div>'],
  ['child prop: a getter', '', '<div><Reader n={api.size} /></div>'],
  ['provider value: a getter', '', '<Ctx.Provider value={{ size: api.size }}><i /></Ctx.Provider>'],
  ['spread attribute', '', '<p {...{ title: joined }}>x</p>'],
  ['signal seed', 'const [s] = createSignal(joined)', '<p>{s()}</p>'],
  ['signal seed: a getter', 'const [s] = createSignal(api.size)', '<p>{s()}</p>'],
  ['memo', 'const m = createMemo(() => joined)', '<p>{m()}</p>'],
  ['memo: a method call', 'const m = createMemo(() => api.count())', '<p>{m()}</p>'],
  ['through a derived const', 'const upper = joined.toUpperCase()', '<p>{upper}</p>'],
  ['through a derived const: a getter', 'const twice = api.size * 2', '<p>{twice}</p>'],
  ['an entry a later getter overrides', "const o = { a: 'x', get ['a']() { return 'g' } }", '<p>{o.a}</p>'],
  ['an entry a later spread of a prop can override', "const o = { a: 'x', ...props.rows, f() {} }", '<p>{o.a}</p>'],
  ['an entry a later dynamic key can override', "const o = { a: 'x', [props.rows[0]]: 'y' }", '<p>{o.a}</p>'],
  ['a child prop read by a same-file child, whole', '', '<div><Reader n={acts} /></div>'],
]

const accepted: Array<[string, string]> = [
  ['a client-only text', '<p>{/* @client */ joined}</p>'],
  ['a client-only child prop', '<div><Reader n={/* @client */ joined} /></div>'],
  ['an event handler', '<p onClick={() => console.log(joined, api.size)}>x</p>'],
  ['functions to a child that never reads them', '<div><Unread items={acts} select={api.pick} /></div>'],
  ['a provider value of a static entry and a method', '<Ctx.Provider value={{ open: api.open, pick: api.pick }}><i /></Ctx.Provider>'],
  ['rows holding handlers handed to a provider', '<Ctx.Provider value={{ rows }}><i /></Ctx.Provider>'],
  ['an unreadable const handed whole to a provider', '<Ctx.Provider value={joined}><i /></Ctx.Provider>'],
  ['the object handed whole', '<div><Unread items={api} /></div>'],
]

test('every template adapter is loaded', () => {
  expect(skipped).toEqual([])
  expect(adapters).toHaveLength(9)
})

describe.each(adapters.map(a => [a.id, a] as const))('unreadable reads on %s', (_id, loaded) => {
  test.each(refused)('refuses %s', (_site, body, jsx) => {
    expect(errorsOf(component(body, jsx), loaded.factory()).some(e => e.startsWith('BF101'))).toBe(true)
  })

  test.each(accepted)('compiles %s', (_site, jsx) => {
    expect(errorsOf(component('', jsx), loaded.factory())).toEqual([])
  })

  // Go's constructor refuses a member passed to a child on its own.
  test.skipIf(_id === 'go-template')('compiles a method handed to a child that reads it', () => {
    expect(errorsOf(component('', '<div><Reader n={api.pick} /></div>'), loaded.factory())).toEqual([])
  })
})
