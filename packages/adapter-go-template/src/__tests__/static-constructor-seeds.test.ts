import { expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

function compile(body: string, types = '', params = '') {
  const adapter = new GoTemplateAdapter()
  const result = compileJSX(`
'use client'
import { createSignal, createMemo } from '@barefootjs/client'
${types}
export function C(${params}) {
  ${body}
}
`, 'C.tsx', { adapter })
  return {
    template: result.files.find(f => f.path.endsWith('.tmpl'))?.content ?? '',
    types: result.files.find(f => f.path.endsWith('.types'))?.content ?? '',
    errors: result.errors,
    settlements: adapter.serverValueSettlements,
  }
}

test('seeds a typed signal slice from the evaluated value', () => {
  const result = compile(`
  const [rows] = createSignal<Row[]>(INITIAL)
  return <p>{rows().length}</p>
  `, `interface Row { label: string; count: number }
const INITIAL = [{ label: 'a\\nb', count: Math.round(2.6) }]`)
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Rows: []Row{Row{Label: "a\\nb", Count: 3}},')
})

test('seeds a block memo from the evaluated value', () => {
  const result = compile(`
  const label = createMemo<string>(() => { if (true) { const fallback = 'no' } return fallback })
  return <p>{label()}</p>
  `, "const fallback = 'yes'")
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Label: "yes",')
})

test('passes the settled block value into a derived memo', () => {
  const result = compile(`
  const label = createMemo<string>(() => { if (true) { const fallback = 'no' } return fallback })
  const full = createMemo(() => label() + suffix)
  return <p>{full()}</p>
  `, "const fallback = 'yes'", "{ suffix }: { suffix: string }")
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Full: "yes" + in.Suffix,')
})

test('seeds a memo that depends on a static signal using the JS double result', () => {
  const result = compile(`
  const [v] = createSignal(0.1 + 0.2)
  const w = createMemo(() => v() * 10)
  return <p>{v()} {w()}</p>
  `)
  expect(result.errors).toEqual([])
  expect(result.types).toContain('V: bf.Number("0.30000000000000004"),')
  expect(result.types).toContain('W: bf.Number("0.30000000000000004") * 10,')
})

test('preserves the existing initializer for a memo the server never reads', () => {
  const result = compile(`
  const label = createMemo<string>(() => { if (true) { const fallback = 'no' } return fallback })
  return <p onClick={() => console.log(label())}>click</p>
  `, "const fallback = 'yes'")
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Label: "",')
})

test('reports a static value that cannot inhabit the declared Go field', () => {
  const result = compile(`
  const label = createMemo<string>(() => (void 0) ?? 2)
  return <p>{label()}</p>
  `)
  expect(result.errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    severity: 'error',
    message: "Cannot seed static memo 'label' into Go type 'string' from 2.",
  }))
  expect(result.types).not.toContain('Label:')
  expect(result.settlements.get('C.memo:label')?.outcome).toBe('refused')
})

test('uses the settled scalar type for an otherwise untyped block memo', () => {
  const result = compile(`
  const label = createMemo(() => {
    var value = 'ready'
    if (true) { var value }
    return value
  })
  return <p>{label()}</p>
  `)
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Label string ')
  expect(result.types).toContain('Label: "ready",')
})

test('keeps a null seed in a memo with a nullable template-literal return type', () => {
  const result = compile(`
  const [count] = createSignal(0)
  const label = createMemo<string | null>(() => {
    if (!count()) return null
    const d = new Date(count())
    return \`Time: \${d.getTime()}\`
  })
  return <p>{label()}</p>
  `)
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Label interface{} ')
  expect(result.types).toContain('Label: nil,')
})

test('reads a settled module member in a dependent memo', () => {
  const result = compile(`
  const [v] = createSignal<number>(CFG.n)
  const w = createMemo(() => v() * 10)
  return <p>{v()} {w()}</p>
  `, 'const CFG = { n: 2 }')
  expect(result.errors).toEqual([])
  expect(result.types).toContain('V: 2,')
  expect(result.types).toContain('W: bf.Number("2") * 10,')
})

test('forwards a settled module member to a numeric child prop', () => {
  const result = compile(`
  const [v] = createSignal<number>(CFG.n)
  return <div><Child value={v()} /></div>
  `, `
const CFG = { n: 2 }
function Child({ value }: { value: number }) {
  return <b>{value}</b>
}`)
  expect(result.errors).toEqual([])
  expect(result.types).toMatch(/ChildInput\{[^}]*\bValue:\s+2,/)
})

test('leaves an incompatible child field unseeded and reports BF101', () => {
  const result = compile(`
  const [v] = createSignal<number>(CFG.n)
  return <div><Child checked={v() as unknown as boolean} /></div>
  `, `
const CFG = { n: 2 }
function Child({ checked }: { checked: boolean }) {
  return <b>{checked ? 'yes' : 'no'}</b>
}`)
  expect(result.errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    severity: 'error',
    message: "The Go template adapter cannot compute prop 'checked' on <Child> in the constructor (call).",
  }))
  expect(result.types).not.toMatch(/ChildInput\{[^}]*\bChecked:/)
})

test('preserves the initializer for a signal the server never reads', () => {
  const result = compile(`
  const [v] = createSignal<number>(CFG.n)
  return <p onClick={() => console.log(v())}>click</p>
  `, 'const CFG = { n: 2 }')
  expect(result.errors).toEqual([])
  expect(result.types).toContain('V: 0,')
})

test('escapes a BOM in a settled static string', () => {
  const result = compile(`
  const [label] = createSignal<string>(CFG.label)
  return <p>{label()}</p>
  `, "const CFG = { label: 'a\\uFEFFb' }")
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Label: "a\\uFEFFb",')
})

test('refuses an isolated UTF-16 surrogate in a settled static string', () => {
  const result = compile(`
  const [label] = createSignal<string>(CFG.label)
  return <p>{label()}</p>
  `, "const CFG = { label: '\\uD800' }")
  expect(result.errors).toContainEqual(expect.objectContaining({ code: 'BF101', severity: 'error' }))
  expect(result.types).not.toContain('Label:')
  expect(result.settlements.get('C.signal:label')?.outcome).toBe('refused')
})

test('bakes a settled object against the synthesized child input struct', () => {
  const result = compile(`
  const [v] = createSignal<Row>(CFG.row)
  return <div><Child value={v()} /></div>
  `, `
interface Row { title: string }
const CFG = { row: { title: 'x' } }
function Child({ value }: { value: { title: string } }) {
  return <b>{value.title}</b>
}`)
  expect(result.errors).toEqual([])
  expect(result.types).toContain('ChildValue{Title: "x"}')
})

test('seeds a settled object for a member read', () => {
  const result = compile(`
  const [attrs] = createSignal(CFG.attrs)
  return <p id={attrs().id}>{attrs().id}</p>
  `, "const CFG = { attrs: { id: 'ready' } }")
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Attrs: bf.SourceMap{"id": "ready"},')
  expect(result.template).toContain('bf_get_exact .Attrs "id"')
  expect(result.settlements.get('C.signal:attrs')?.outcome).toBe('seeded')
})

test.each([
  ['module member', 'const value = createMemo(() => CFG.row)'],
  ['signal identity', `const [v] = createSignal(CFG.row)
  const value = createMemo(() => v())`],
])('reads source keys from a settled object memo (%s)', (_label, declarations) => {
  const result = compile(`
  ${declarations}
  return <p>{value().title}{value().title === 'x' ? 'yes' : 'no'}</p>
  `, "const CFG = { row: { title: 'x' } }")
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Value: bf.SourceMap{"title": "x"},')
  expect(result.template).toContain('bf_text (bf_get_exact .Value "title")')
  expect(result.template).toContain('if bf_eq (bf_string (bf_get_exact .Value "title")) "x"')
})

test.each([
  ['prop-derived', 'props.title', 'props: { title: string }', '"props": map[string]any{"title": in.Title}', ['(bf_get_exact .Value "title")', '(bf_get_exact .Identity "title")']],
  ['static', "'x'", '', '{"title": "x"}', ['(bf_get_exact .Value "title")', '(bf_get_exact .Identity "title")']],
])('reads members using the computed memo map representation (%s)', (_label, title, params, seed, reads) => {
  const result = compile(`
  const value = createMemo(() => { return { title: ${title} } })
  const identity = createMemo(() => value())
  return <p>{value().title}{identity().title}</p>
  `, '', params)
  expect(result.errors).toEqual([])
  expect(result.types).toContain(seed)
  for (const read of reads) expect(result.template).toContain(`bf_text ${read}`)
})

test.each([
  ['empty', '{}'],
  ['scalar attributes', "{ id: 'ready', hidden: true, 'data-count': 2 }"],
  ['mixed members', `{
    id: 'ready', hidden: true, 'data-values': [1, 2], class: 'base', className: 'active',
    viewBox: '0 0 1 1', strokeWidth: 2, style: { marginTop: 2, margin: 1 },
  }`],
  ['array member', "{ 'data-values': [1, 2] }"],
])('leaves a settled spread with %s unseeded and reports one BF101', (_label, bag) => {
  const result = compile(`
  const [attrs] = createSignal(CFG.attrs)
  return <svg><path {...attrs()} /></svg>
  `, `const CFG = { attrs: ${bag} }`)
  expect(result.errors).toEqual([expect.objectContaining({
    code: 'BF101',
    severity: 'error',
    message: expect.stringContaining("JSX spread '{...attrs()}' on an intrinsic element"),
  })])
  expect(result.types).not.toMatch(/Spread_\w+: /)
})

test('rounds each operation in a chained memo over a settled number', () => {
  const result = compile(`
  const [v] = createSignal<number>(CFG.n)
  const w = createMemo(() => v() * 3)
  const k = createMemo(() => w() - 2)
  return <p>{k()}</p>
  `, 'const CFG = { n: 3002399751580331 }')
  expect(result.errors).toEqual([])
  expect(result.types).toContain('W: bf.Number("3002399751580331") * 3,')
  expect(result.types).toContain('K: (float64(bf.Number("3002399751580331") * 3)) - 2,')
})

test('passes a settled number directly into an optional child input', () => {
  const result = compile(`
  const [v] = createSignal<number>(CFG.n)
  return <Child value={v()} />
  `, `
const CFG = { n: 2 }
function Child({ value = 1 }: { value?: number }) {
  return <b>{value}</b>
}`)
  expect(result.errors).toEqual([])
  expect(result.types).toContain('Value: bf.Coerce(ChildInput{}.Value, bf.Some[float64](2)),')
})

test.each([
  ['value={props.word.split(\'-\')[0]} label="override"', 0],
  ['label="override" value={props.word.split(\'-\')[0]}', 0],
  ['value={props.word.split(\'-\')[0]}', 1],
] as const)('only follows the default used by <Child %s />', (attrs, count) => {
  const result = compile(
    `return <Child ${attrs} />`,
    'function Child({ value, label = value }: { value: string; label?: string }) { return <p>{label}</p> }',
    'props: { word: string }',
  )
  const errors = result.errors.filter(error => error.code === 'BF101')
  expect(errors).toHaveLength(count)
  if (count) expect(errors[0]?.message).toContain("prop 'value'")
})

test.each([
  ['onSelect', "Prop 'onSelect' on <Child> is an event-named child input", 7, 16],
  ['selected', "'seed'", 6, 8],
] as const)('reports one BF101 for an unsupported signal seed passed as %s', (name, message, line, column) => {
  const result = compile(
    `const [seed] = createSignal(props.word.split('-')[0])
  return <Child ${name}={seed()} callback={() => console.log(seed())} />`,
    `function Child({ ${name} }: { ${name}: string; callback: () => void }) { return <p>{${name}}</p> }`,
    'props: { word: string }',
  )
  const errors = result.errors.filter(error => error.code === 'BF101')
  expect(errors).toHaveLength(1)
  expect(errors[0]?.message).toContain(message)
  expect(errors[0]?.loc.start).toEqual({ line, column })
})

test('refuses an unlowered prop that a computed rest lookup can read', () => {
  const result = compile(
    `return <Child pick="value" value={props.word.split('-')[0]} />`,
    'function Child({ pick, ...rest }: { pick: string; [key: string]: string }) { return <p>{rest[pick]}</p> }',
    'props: { word: string }',
  )
  const errors = result.errors.filter(error => error.code === 'BF101')
  expect(errors).toHaveLength(1)
  expect(errors[0]?.message).toContain("prop 'value'")
})

test('keeps a callback that captures an unsupported seed client-only', () => {
  const result = compile(
    `const [seed] = createSignal(props.word.split('-')[0])
  return <Child onSelect={() => console.log(seed())} />`,
    'function Child({ onSelect }: { onSelect: () => void }) { return <button onClick={onSelect}>Pick</button> }',
    'props: { word: string }',
  )
  expect(result.errors).toEqual([])
})
