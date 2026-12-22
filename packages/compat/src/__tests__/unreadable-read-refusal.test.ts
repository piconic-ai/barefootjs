/**
 * A read no template can compute is refused by one compiler check
 * (`checkUnreadableReads`, #4159), not by the node an adapter emits: only a
 * read known to be rendered wrong is refused, and a position that check misses
 * renders empty without a diagnostic. Each read site is pinned here on every
 * template adapter, beside the reads that must keep compiling.
 */
import { describe, test, expect, setDefaultTimeout } from 'bun:test'
import { harnessProgramFor } from '../../../adapter-tests/src/harness-program'
import { compileJSX, type TemplateAdapter } from '@barefootjs/jsx'
import { loadCompatAdapters } from '../adapter-registry'

const { loaded, skipped } = await loadCompatAdapters()
// Hono runs the component itself on the server, so it reads every value.
const adapters = loaded.filter(a => a.id !== 'hono')

// Each case declares only what it reads: a component with many such consts
// takes the compiler exponentially longer.
const API = `const api = { get size() { return props.rows.length }, count() { return props.rows.length }, show() {}, hide() {}, label: 'l' }`
const JOINED = `const joined = props.rows.map(([first]) => first).join('')`
const UPPER = `${JOINED}\n  const upper = joined.toUpperCase()`
const ALIAS = `${JOINED}\n  const alias = joined`
const ACTS = `const acts = props.rows.map(row => () => row)`
const FOUND = `const found = props.rows.some(([first]) => first)`
const NOTHING = `const nothing = props.rows.forEach(row => console.log(row))`
const V = `const V = { p: 'x' }`
const OPEN = `const [open] = createSignal(false)`

const component = (decls: readonly string[], jsx: string) => `
'use client'
import { createSignal, createMemo, createContext } from '@barefootjs/client'
import Imported from './imported'
import * as UI from './ui'
import { Menu } from './menu'
const Ctx = createContext<any>(null)
function Unread(props: { x?: any; children?: any }) { return <i>c</i> }
function Reader(props: { n?: any }) { return <i>{props.n}</i> }
function Forwarder(props: { n?: any }) { return <Imported n={props.n} /> }
export function C(props: { rows: string[] }) {
  ${decls.join('\n  ')}
  return ${jsx}
}
`

// One type-checked Program per source, shared by the adapters: only the last is
// kept, so the cases run source by source rather than adapter by adapter.
let shared: { source: string; program: ReturnType<typeof harnessProgramFor> } | undefined
const errorsOf = (source: string, adapter: TemplateAdapter): string[] => {
  if (shared?.source !== source) shared = { source, program: harnessProgramFor(source, 'C.tsx') }
  return compileJSX(source, 'C.tsx', { adapter, siblingTemplatesRegistered: true, program: shared.program })
    .errors.filter(e => e.severity === 'error').map(e => `${e.code} ${e.message}`)
}

// Direct reads the server render gets wrong.
const refused: Array<[string, string[], string]> = [
  ['text: a callback const', [JOINED], '<p>{joined}</p>'],
  ['text: a getter', [API], '<p>{api.size}</p>'],
  ['text: a method call', [API], '<p>{api.count()}</p>'],
  ['attribute', [JOINED], '<p title={joined}>x</p>'],
  ['attribute: a getter', [API], '<p title={api.size}>x</p>'],
  ['style', [JOINED], '<p style={{ color: joined }}>x</p>'],
  ['class', [JOINED], '<p className={joined}>x</p>'],
  ['class: in a template literal', [API], '<p className={`a ${api.size}`}>x</p>'],
  ['condition', [API], '<p>{api.size > 0 ? <b>y</b> : null}</p>'],
  ['condition: a callback const', [JOINED], '<p>{joined ? <b>y</b> : null}</p>'],
  ['condition: a boolean callback const', [FOUND], '<p>{found ? <b>y</b> : null}</p>'],
  ['loop source', [JOINED], '<ul>{joined.split("").map(c => <li key={c}>{c}</li>)}</ul>'],
  ['loop source: the const itself', [ACTS], '<ul>{acts.map((a, i) => <li key={i}>x</li>)}</ul>'],
  ['loop row', [API], '<ul>{props.rows.map(r => <li key={r}>{api.size}</li>)}</ul>'],
  ['an element inside a provider', [API], '<Ctx.Provider value={1}><p>{api.size}</p></Ctx.Provider>'],
  ['child prop rendered by a same-file child', [JOINED], '<div><Reader n={joined} /></div>'],
  ['child prop rendered by a same-file child: a getter', [API], '<div><Reader n={api.size} /></div>'],
  ['child prop rendered by a same-file child: a method call', [API], '<div><Reader n={api.count()} /></div>'],
  ['spread attribute', [JOINED], '<p {...{ title: joined }}>x</p>'],
  ['signal seed', [JOINED, 'const [s] = createSignal(joined)'], '<p>{s()}</p>'],
  ['signal seed: a getter', [API, 'const [s] = createSignal(api.size)'], '<p>{s()}</p>'],
  ['memo', [JOINED, 'const m = createMemo(() => joined)'], '<p>{m()}</p>'],
  ['memo: a method call', [API, 'const m = createMemo(() => api.count())'], '<p>{m()}</p>'],
  ['through a derived const', [UPPER], '<p>{upper}</p>'],
  ['through a derived const: a getter', [API, 'const twice = api.size * 2'], '<p>{twice}</p>'],
  ['an entry a later getter overrides', ["const o = { a: 'x', get ['a']() { return 'g' } }"], '<p>{o.a}</p>'],
]

// Nothing shows the server render reads a wrong value here, so these build.
const accepted: Array<[string, string[], string]> = [
  ['a client-only text', [JOINED], '<p>{/* @client */ joined}</p>'],
  ['a client-only child prop', [JOINED], '<div><Reader n={/* @client */ joined} /></div>'],
  ['an event handler', [API, JOINED], '<p onClick={() => console.log(joined, api.size)}>x</p>'],
  ['functions to a child that never reads them', [ACTS], '<div><Unread x={acts} /></div>'],
  ['a method call inside a provided function', [API], '<Ctx.Provider value={{ show: () => api.show() }}><i /></Ctx.Provider>'],
  ['destructured methods provided', [API, 'const { show, hide } = api'], '<Ctx.Provider value={{ show, hide }}><i /></Ctx.Provider>'],
  ['a chosen method provided', [API, OPEN], '<Ctx.Provider value={{ toggle: open() ? api.hide : api.show }}><i /></Ctx.Provider>'],
  ['a method alias to a child that never reads it', [API, 'const go = api.show'], '<div><Unread x={go} /></div>'],
  ['a derived callback const to a child that never reads it', [UPPER], '<div><Unread x={upper} /></div>'],
  ['a callback const alias provided', [ALIAS], '<Ctx.Provider value={alias}><i /></Ctx.Provider>'],
  ['a method alias to an imported component', [API, 'const go = api.show'], '<div><Imported run={go} /></div>'],
  ['a callback const to a namespace member', [JOINED], '<div><UI.Item value={joined} /></div>'],
  ['a callback const to an imported object member', [JOINED], '<div><Menu.Item value={joined} /></div>'],
  ['a getter provided', [API], '<Ctx.Provider value={{ size: api.size }}><i /></Ctx.Provider>'],
  ['a callback const through a forwarding child', [JOINED], '<div><Forwarder n={joined} /></div>'],
  ['the children of a component that drops them', [JOINED], '<div><Unread>{joined}</Unread></div>'],
  ['elements in the children of an imported component', [API, JOINED], '<div><Imported><p title={joined}>{api.size}</p></Imported></div>'],
  ['a method in text, which shows nothing', [API], '<p>{api.show}</p>'],
  ['a boolean callback const in text, which shows nothing', [FOUND], '<p>{found}</p>'],
  ['a comparison in text, which shows nothing', [API], '<p>{api.size > 0}</p>'],
  ['an array of functions in text, which may show nothing', [ACTS], '<p>{acts}</p>'],
  ['an array of functions a same-file child prints', [ACTS], '<div><Reader n={acts} /></div>'],
  ['a callback method with no result', [NOTHING], '<p>{nothing}</p>'],
  ['an entry beside a computed key with no static value', [V, "const s = { base: 'btn', [V.p]: 'bg' }"], '<p>{s.base}</p>'],
  ['an entry beside a template computed key', ["const s = { base: 'btn', [`x${props.rows.length}`]: 'bg' }"], '<p>{s.base}</p>'],
  ['an entry beside a symbol key and a method', ["const s = { base: 'btn', [Symbol.iterator]: null, f() {} }"], '<p>{s.base}</p>'],
  ['an entry before a spread of a prop', ["const o = { a: 'x', ...props.rows, f() {} }"], '<p>{o.a}</p>'],
  ['the object handed whole', [API], '<div><Unread x={api} /></div>'],
]

// The first case of a source type-checks it, which a loaded runner can stretch well past a second.
setDefaultTimeout(30_000)

describe.each(refused)('%s', (_site, decls, jsx) => {
  test.each(adapters.map(a => [a.id, a] as const))('is refused on %s', (_id, loaded) => {
    expect(errorsOf(component(decls, jsx), loaded.factory()).some(e => e.startsWith('BF101'))).toBe(true)
  })
})

// Go's constructor refuses these child props on its own.
const GO_REFUSES = new Set([
  'a callback const through a forwarding child',
  'an array of functions a same-file child prints',
])

describe.each(accepted)('%s', (site, decls, jsx) => {
  test.each(adapters.map(a => [a.id, a] as const))('compiles on %s', (id, loaded) => {
    if (id === 'go-template' && GO_REFUSES.has(site)) return
    expect(errorsOf(component(decls, jsx), loaded.factory())).toEqual([])
  })
})
