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

  test('a request memo, which the constructor lowers itself, takes its source keys', () => {
    const { types, template } = compile(component(`
  const [searchParams] = createSearchParams()
  const m = createMemo(() => { const sp = searchParams(); return { name: sp.get('a') ?? 'n', Name: sp.get('b') ?? 'N' } })
  return <p>{m().name}{m().Name}</p>`))
    expect(types).toContain('M: map[string]interface{}{')
    expect(types).toContain('"name": ')
    expect(types).toContain('"Name": ')
    expect(template).toContain('bf_get_exact .M "name"')
    expect(template).toContain('bf_get_exact .M "Name"')
  })

  test('an object that may be a struct is not stored in a map-typed field', () => {
    const source = component(`
  const m = createMemo(() => props.item ?? { name: 'd' })
  return <p>{m().name}</p>`, 'props: { item?: Item }')
    const result = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.errors).toContainEqual(expect.objectContaining({ code: 'BF101', severity: 'error' }))
  })
})

describe('member values on a real Go render', () => {
  test('a boolean member renders no text, and a nullish one omits its attribute', async () => {
    const html = await render(component(`
  const [off] = createSignal(false)
  const m = createMemo(() => ({ off: off(), note: props.note, zero: 0, empty: '' }))
  return <p title={m().note} lang={m().empty} data-off={m().off} data-zero={m().zero}>[{m().off}][{m().off && 'x'}][{m().note}][{m().zero}]</p>`,
    'props: { note?: string }'))
    expect(html).toContain('<p lang="" data-off="false" data-zero="0">[][][][0]</p>')
  })

  test('a spread struct prop overlays the entries before it, its absent fields excepted', async () => {
    const html = await render(component(`
  const m = createMemo(() => ({ name: 'before', note: 'before', ...props.item, last: 1 }))
  return <p>{m().name}|{m().note}|{m().last}</p>`, 'props: { item: Item }'), { item: { name: 'n' } })
    expect(html).toContain('<p>n|before|1</p>')
  })

  test('a key missing by case only reads as undefined at every depth', async () => {
    const html = await render(component(`
  const [a] = createSignal('v')
  const m = createMemo((): any => ({ Name: a(), deep: { Name: a() } }))
  return <p>[{m().name}][{m().Name}][{m().deep.name}][{m().deep.Name}]</p>`))
    expect(html).toContain('<p>[][v][][v]</p>')
  })

  test('a child reads an untyped object by the keys its parent wrote', async () => {
    const html = await render(`
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
function Kid(props: { data: any }) {
  return <i>{props.data.label}|{props.data.Label}|{props.data.id}</i>
}
export function C() {
  const [searchParams] = createSearchParams()
  const m = createMemo(() => ({ label: searchParams().get('s') ?? 'd', id: 'i' }))
  return <p><Kid data={m()} /></p>
}
`)
    expect(html).toContain('<i>d||i</i>')
  })

  test('a boolean read off a found row renders no text', async () => {
    const html = await render(component(`
  const [on] = createSignal(true)
  const m = createMemo(() => ({ rows: [{ id: 'x', on: on() }] }))
  return <p>[{m().rows.find(row => row.id === 'x').on}]</p>`))
    expect(html).toContain('<p>[]</p>')
  })
})
