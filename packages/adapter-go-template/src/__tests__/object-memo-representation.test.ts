/**
 * A memo that returns an object literal: the keys its constructor writes and
 * the keys its template reads come from one decision (`objectMemoSeed`).
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter'
import { renderGoTemplateComponent } from '../test-render'

function component(body: string, params = ''): string {
  return `
'use client'
import { createMemo, createSignal, createSearchParams } from '@barefootjs/client'
type Item = { name: string; note?: string }
export function C(${params}) {
  ${body}
}
`
}

function compile(source: string) {
  const result = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const content = (type: string) => result.files.find(file => file.type === type)?.content ?? ''
  return { types: content('types'), template: content('markedTemplate') }
}

async function render(source: string, props: Record<string, unknown> = {}): Promise<string> {
  const html = await renderGoTemplateComponent({ source, adapter: new GoTemplateAdapter(), props })
  return html.replace(/<!--.*?-->/g, '').replace(/ bf[-\w]*="[^"]*"/g, '').replace(/ {2,}/g, ' ').replace(/ >/g, '>')
}

describe('seed and read agree on the key spelling', () => {
  test('an evaluated object is read by its source key', () => {
    const { types, template } = compile(component(`
  const [a] = createSignal('v')
  const m = createMemo(() => ({ k: a() }))
  return <p>{m().k}</p>`))
    expect(types).toContain('\tM interface{} `json:"-"`')
    expect(types).toContain('M: bf.EvalExpr(')
    expect(template).toContain('bf_get_exact .M "k"')
  })

  test('a map-typed field keeps its type and takes the evaluated object', () => {
    const { types, template } = compile(component(`
  const [a] = createSignal('v')
  const m = createMemo<{ k: string }>(() => ({ k: a() }))
  return <p>{m().k}</p>`))
    expect(types).toContain('\tM map[string]interface{} `json:"-"`')
    expect(types).toContain('M: bf.Merge(bf.EvalExpr(')
    expect(template).toContain('bf_get_exact .M "k"')
  })

  test('a memo the constructor lowers itself keeps its Go field keys', () => {
    const { types, template } = compile(component(`
  const [searchParams] = createSearchParams()
  const params = createMemo(() => { const sp = searchParams(); return { sort: sp.get('sort') ?? 'date' } })
  const text = createMemo(() => params().sort + '!')
  return <p>{params().sort}{text()}</p>`))
    expect(types).not.toContain('"sort": ')
    expect(template).toContain('.Params.Sort')
  })

  test.each([
    ['a struct prop', '...props.item', 'props: { item: Item }'],
    ['an untyped prop', '...props.item', 'props: { item: any }'],
    ['a memo kept with Go field keys', '...low()', 'props: { x: string }'],
  ])('a memo that spreads %s is read as Go fields', (_label, spread, props) => {
    const low = spread === '...low()' ? 'const low = createMemo(() => { const x = props.x; return { name: x } })' : ''
    const { template } = compile(component(`
  ${low}
  const m = createMemo(() => ({ ${spread}, n: 1 }))
  return <p>{m().name}</p>`, props))
    expect(template).toContain('.M.Name')
  })

  test('an object that may be a struct is not stored in a map-typed field', () => {
    const source = component(`
  const m = createMemo(() => props.item ?? { name: 'd' })
  return <p>{m().name}</p>`, 'props: { item?: Item }')
    const result = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.errors).toContainEqual(expect.objectContaining({ code: 'BF101', severity: 'error' }))
  })
})

// Only a member read finds the source keys of an evaluated object, so any other
// use is refused rather than rendered empty.
describe('an object memo used other than by member read, beside a loop', () => {
  const MEMOS = `
  const [a] = createSignal(props.x)
  const m = createMemo(() => ({ k: a(), deep: { k: a() }, rows: [{ k: a() }], tags: [a()] }))`
  const ROWS = "<ul>{['1'].map(id => <li key={id}>{id}</li>)}</ul>"
  const source = (jsx: string, more = '') => `'use client'
import { createContext, createMemo, createSignal, useContext } from '@barefootjs/client'
const Ctx = createContext<any>({ k: 'default' })
function Reader() { const value = useContext(Ctx); return <i>{value.k}</i> }
function Any(props: { d: any }) { return <i>{props.d.k}</i> }
function Text(props: { d: string }) { return <i>{props.d}</i> }
export function C(props: { x: string; u?: any }) {${MEMOS}
  ${more}
  return <div>${jsx}${ROWS}</div>
}`
  const refusals = (code: string) => compileJSX(code, 'test.tsx', { adapter: new GoTemplateAdapter() }).errors
    .filter(error => error.code === 'BF101' && error.severity === 'error')

  test.each([
    ['passed to an untyped child prop', '<Any d={m()} />', ''],
    ['chosen by an operator for a child prop', '<Any d={props.x && m()} />', ''],
    ['an inner object passed to a child', '<Any d={m().deep} />', ''],
    ['held by another memo passed to a child', '<Any d={o()} />', 'const o = createMemo(() => ({ ...m(), z: 1 }))'],
    ['held by a const passed to a child', '<Any d={o} />', 'const o = m()'],
    ['a row passed to a child', '<ol>{m().rows.map(r => <li key={r.k}><Any d={r} /></li>)}</ol>', ''],
    ['rows of a row component', '{m().rows.map(r => <Any key={r.k} d={r} />)}', ''],
    ['given to a context provider', '<Ctx.Provider value={m()}><Reader /></Ctx.Provider>', ''],
    ['a member given to a context provider in a literal', '<Ctx.Provider value={{ k: m().k }}><Reader /></Ctx.Provider>', ''],
    ['a scalar passed to an untyped child prop', '<Any d={m().k} />', ''],
    ['a number passed to a string prop', '<Text d={m().tags.length as any} />', ''],
    ['given to a signal', '<p>{s().k}</p>', 'const [s] = createSignal(m())'],
    ['printed as text', '<p>{m()}</p>', ''],
    ['printed in an attribute', '<p title={m().deep}>t</p>', ''],
    ['printed in a template literal', '<p>{`a ${m().deep}`}</p>', ''],
    ['an array member printed in an attribute', '<p title={m().tags}>t</p>', ''],
    ['an array member printed in a template literal', '<p title={`a ${m().tags}`}>t</p>', ''],
    ['an array member as a boolean attribute', '<p hidden={m().tags}>t</p>', ''],
    ['an array held by a const printed in an attribute', '<p title={o}>t</p>', 'const o = m().tags'],
    ['a row printed as text', '<ol>{m().rows.map(r => <li key={r.k}>{r}</li>)}</ol>', ''],
    ['a loop body local printed as text', '<ol>{m().rows.map(r => { const d = r; return <li key={r.k}>{d}</li> })}</ol>', ''],
    ['a found row printed in an attribute', "<p title={m().rows.find(r => r.k === 'v')}>t</p>", ''],
    ['a member of unknown type printed in an attribute', '<p title={o().u}>t</p>', 'const o = createMemo(() => ({ u: props.u }))'],
    ['read through a branch', '<p>{(props.x ? m() : m().deep).k}</p>', ''],
    ['rows chosen by a branch', '<ol>{(props.x ? m().rows : []).map(r => <li key={r.k}>{r.k}</li>)}</ol>', ''],
  ])('%s is refused', (_label, jsx, more) => {
    expect(refusals(source(jsx, more))).not.toEqual([])
  })

  test.each([
    ['a member passed to a scalar prop', '<Text d={m().k} />', ''],
    ['a row member passed to a scalar prop', '<ol>{m().rows.map(r => <li key={r.k}><Text d={r.k} /></li>)}</ol>', ''],
    ['a scalar member printed in an attribute', '<p title={m().k} class={`a ${m().deep.k}`}>t</p>', ''],
    ['a row member printed as text and in an attribute', '<ol>{m().rows.map(r => <li key={r.k} title={r.k}>{r.k}</li>)}</ol>', ''],
    ['scalar rows printed', '<ol>{m().tags.map(t => <li key={t} title={t}>{t}</li>)}</ol>', ''],
    ['an array member as text', '<p>{m().tags}</p>', ''],
    ['read through a local of the loop body', '<ol>{m().rows.map(r => { const d = m().deep; return <li key={r.k}>{d.k}</li> })}</ol>', ''],
  ])('%s compiles', (_label, jsx, more) => {
    expect(refusals(source(jsx, more))).toEqual([])
  })

  test('a loop body local that holds an inner object reads its source key', () => {
    const { template } = compile(source('<ol>{m().rows.map(r => { const d = m().deep; return <li key={r.k}>{d.k}</li> })}</ol>'))
    expect(template).toContain('{{$d := bf_get_exact $.M "deep"}}')
    expect(template).toContain('bf_get_exact $d "k"')
  })
})

// One read whose value is not proven leaves every read of the memo as a Go
// field read, whatever the Go type of its field.
describe('an object memo with a read that is not proven', () => {
  const PROPS = 'props: { d: any; rows: any; item: Item }'
  const MEMO = "const [a] = createSignal('v'); const m = createMemo(() => ({ k: a(), tags: [a()], deep: { k: a() }, item: props.d, struct: props.item }))"
  test.each([
    ['a member of an untyped prop', '<p>{m().k}{m().item.name}</p>', '.M.Item.Name'],
    ['an untyped prop as text', '<p>{m().k}{m().item}</p>', '.M.Item'],
    ['an array in an attribute', '<p title={m().tags}>{m().k}</p>', '.M.Tags'],
    ['an object as text', '<p>{m().k}{m().deep}</p>', '.M.Deep'],
    ['a string in a boolean attribute', '<p hidden={m().k}>{m().k}</p>', '.M.K'],
    ['a style value', '<p style={m().k}>{m().k}</p>', '.M.K'],
    ['a namespaced URL', '<a xlink:href={m().k}>{m().k}</a>', '.M.K'],
    ['a name that holds a URL', '<p image-url={`${m().k}/x`}>{m().k}</p>', '.M.K'],
    ['a nullish first arm', '<p title={m().k ? null : m().k}>{m().k}</p>', '.M.K'],
    ['a nullish arm of an inner ternary', "<p title={m().k ? 'x' : props.d ? 'y' : null}>{m().k}</p>", '.M.K'],
    ['a nullish arm inside an operator', "<p title={m().k && (props.d ? 'y' : null)}>{m().k}</p>", '.M.K'],
  ])('%s', (_label, jsx, read) => {
    const { template } = compile(component(`
  ${MEMO}
  return ${jsx}`, PROPS))
    expect(template).toContain(read)
    expect(template).toContain('.M.K')
    expect(template).not.toContain('bf_get')
  })

  test('a memo built from it does not change that', () => {
    const { template } = compile(component(`
  ${MEMO}
  const more = createMemo(() => ({ ...m(), z: 1 }))
  return <p title={more().tags}>{m().k}{more().k}</p>`, PROPS))
    expect(template).toContain('.M.K')
    expect(template).toContain('.More.K')
    expect(template).not.toContain('bf_get')
  })

  test('a handler or a client-only read of it is no server read', () => {
    const { template } = compile(component(`
  ${MEMO}
  return <p title={/* @client */ m().tags} onClick={() => console.log(m())}>{m().k}</p>`, PROPS))
    expect(template).toContain('bf_get_exact .M "k"')
  })
})

describe('member values on a real Go render', () => {
  test('a ternary omits its attribute by its last arm', async () => {
    const html = await render(component(`
  const [on] = createSignal(false)
  const m = createMemo(() => ({ k: 'v', on: on() }))
  return <p title={m().on ? m().k : undefined} lang={m().on ? 'a' : m().k}>x</p>`))
    expect(html).toContain('<p lang="v">x</p>')
  })

  test('a boolean member renders no text, and a nullish one omits its attribute', async () => {
    const html = await render(component(`
  const [off] = createSignal(false)
  const m = createMemo(() => ({ off: off(), note: props.note, zero: 0, empty: '' }))
  return <p title={m().note} lang={m().empty} data-off={m().off} data-zero={m().zero}>[{m().off}][{m().off && 'x'}][{m().note}][{m().zero}]</p>`,
    'props: { note?: string }'))
    expect(html).toContain('<p lang="" data-off="false" data-zero="0">[][][][0]</p>')
  })

  test('rows holding a memo kept with Go field keys render its members', async () => {
    const html = await render(component(`
  const [searchParams] = createSearchParams()
  const params = createMemo(() => { const sp = searchParams(); return { sort: sp.get('sort') ?? 'date' } })
  const list = createMemo(() => [params()])
  return <ul>{list().map(item => <li key={item.sort}>{item.sort}</li>)}</ul>`))
    expect(html).toContain('>date</li>')
  })

  test('a key missing by case only reads as undefined at every depth', async () => {
    const html = await render(component(`
  const [a] = createSignal('v')
  const m = createMemo((): any => ({ Name: a(), deep: { Name: a() } }))
  return <p>[{m().name}][{m().Name}][{m().deep.name}][{m().deep.Name}]</p>`))
    expect(html).toContain('<p>[][v][][v]</p>')
  })

  test('a boolean read off a found row renders no text', async () => {
    const html = await render(component(`
  const [on] = createSignal(true)
  const m = createMemo(() => ({ rows: [{ id: 'x', on: on() }] }))
  return <p>[{m().rows.find(row => row.id === 'x').on}]</p>`))
    expect(html).toContain('<p>[]</p>')
  })
})

describe('reads that no object memo is behind', () => {
  // The value is whatever the host passes, so the dot read, which also finds
  // a method and a Go-cased key, must stay (`bf_get` finds neither).
  test('a member read of an untyped prop is a Go field read in every position', () => {
    const { template } = compile(component(`
  const [on] = createSignal({ flag: true })
  return (
    <div title={props.data.name}>
      <p>{props.data.name}{props.data.deep.name}{props.data.name === 'x' ? 'y' : 'n'}{on().flag}</p>
      <ul>{props.data.rows.map((row: any) => <li key={row.id}>{row.name}</li>)}</ul>
      <ul>{props.record.rows.toSorted((a: any, b: any) => a.id.localeCompare(b.id)).map((row: any) => <li key={row.id}>{row.name}</li>)}</ul>
      <p>{props.data.rows.find((row: any) => row.id === 'x').name}</p>
    </div>
  )`, 'props: { data: any; record: Record<string, any> }'))
    const body = template.slice(template.indexOf('<div'))
    expect(body.replace(/>\s+</g, '><')).toMatchInlineSnapshot(`
      "<div title="{{bf_text .Data.Name}}" bf-s="{{bfScopeAttr .}}" {{bfHydrationAttrs .}} {{bfPropsAttr .}}{{if .BfDataKey}} data-key="{{.BfDataKey}}"{{end}} bf="s11"><p bf="s4">{{bfTextStart "s0"}}{{bf_text .Data.Name}}{{bfTextEnd}}{{bfTextStart "s1"}}{{bf_text .Data.Deep.Name}}{{bfTextEnd}}{{if bf_eq (bf_string .Data.Name) "x"}}{{bfComment "cond-start:s2"}}{{"y"}}{{bfComment "cond-end:s2"}}{{else}}{{bfComment "cond-start:s2"}}{{"n"}}{{bfComment "cond-end:s2"}}{{end}}{{bfTextStart "s3"}}{{bfTextEnd}}</p><ul bf="s6">{{bfComment "loop:l0"}}{{range $_, $row := .Data.Rows}}<li data-key="{{bf_text .ID}}">{{bfTextStart "s5"}}{{bf_text .Name}}{{bfTextEnd}}</li>{{end}}{{bfComment "/loop:l0"}}</ul><ul bf="s8">{{bfComment "loop:l1"}}{{range $_, $row := (bf_sort .Record.Rows "field" "ID" "string" "asc")}}<li data-key="{{bf_text .ID}}">{{bfTextStart "s7"}}{{bf_text .Name}}{{bfTextEnd}}</li>{{end}}{{bfComment "/loop:l1"}}</ul><p bf="s10">{{bfTextStart "s9"}}{{with bf_find_eval .Data.Rows "{\\"kind\\":\\"binary\\",\\"op\\":\\"===\\",\\"left\\":{\\"kind\\":\\"member\\",\\"object\\":{\\"kind\\":\\"identifier\\",\\"name\\":\\"row\\"},\\"property\\":\\"id\\"},\\"right\\":{\\"kind\\":\\"literal\\",\\"value\\":\\"x\\"}}" "row" true bf_env}}{{.Name}}{{end}}{{bfTextEnd}}</p></div>
      {{- end}}
      "
    `)
  })

  test('a member read of a destructured untyped prop is a Go field read', () => {
    const { template } = compile(component(`
  return <p title={data.name}>{data.name}{data.deep.name}</p>`, '{ data }: { data: any }'))
    expect(template).toContain('title="{{bf_text .Data.Name}}"')
    expect(template).toContain('{{bf_text .Data.Name}}{{bfTextEnd}}')
    expect(template).toContain('{{bf_text .Data.Deep.Name}}')
  })
})
