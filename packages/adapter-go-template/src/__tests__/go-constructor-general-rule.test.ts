import { expect, test } from 'bun:test'
import { normalizeHTML } from '../../../adapter-tests/src/html-normalize'
import { compileFixtureJSX, registerFixtureSiblingShapes } from '../../../adapter-tests/src/harness-program'
import { GoTemplateAdapter } from '../adapter'
import { renderGoTemplateComponent } from '../test-render'

const parentProps = "props: { word: string; key: 'a' | 'b'; label?: string; onPick?: () => void }"

const compile = (body: string, declarations = '', adapter = new GoTemplateAdapter(), signature = parentProps) => {
  const source = `'use client'
import { createMemo, createSignal } from '@barefootjs/client'
${declarations}
export function Parent(${signature}) {
  ${body}
}
`
  return compileFixtureJSX(source, 'parent.tsx', { adapter })
}

const child = 'function Child({ value }: { value: string }) { return <p>{value}</p> }'

test.each([
  ['signal', "const [value] = createSignal(props.word.split('-').length)\n  return <p>{value()}</p>"],
  ['memo', "const value = createMemo(() => props.word.split('-').length)\n  return <p>{value()}</p>"],
  ['child prop', "return <Child value={props.word.split('-')[0]} />"],
])('reports one BF101 at an unsupported %s', (position, body) => {
  const errors = compile(body, position === 'child prop' ? child : '').errors
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    code: 'BF101',
    severity: 'error',
    loc: { file: 'parent.tsx', start: { line: 5, column: position === 'child prop' ? 16 : 8 } },
  })
})

test.each([
  ['signal', 'const [value] = createSignal(labels[props.key])\n  return <p>{value()}</p>'],
  ['memo', 'const value = createMemo(() => labels[props.key] ?? "missing")\n  return <p>{value()}</p>'],
  ['child prop', 'return <Child value={props.word.length > 1 ? "long" : "short"} />'],
])('evaluates a supported %s in the constructor', (position, body) => {
  const declarations = position === 'child prop' ? child : "const labels = { a: 'first', b: 'second' }"
  const result = compile(body, declarations)
  expect(result.errors).toEqual([])
  expect(result.files.find(file => file.type === 'types')?.content).toContain('Value: bf.')
  expect(result.files.find(file => file.type === 'types')?.content).toContain('bf.EvalExpr(')
})

test.each([
  ['signal', "const [value] = createSignal(props.word.split('-').length)\n  return <p>ready</p>", ''],
  ['memo', "const value = createMemo(() => props.word.split('-').length)\n  return <p>ready</p>", ''],
  ['child prop', "return <Child value={props.word.split('-')[0]} />", 'function Child({ value }: { value: string }) { return <p>ready</p> }'],
])('allows an unread %s', (_position, body, declarations) => {
  expect(compile(body, declarations).errors).toEqual([])
})

const childReadShapes = [
  ['props object', "function Child(props: { value: string }) { return <p>{props.value}</p> }"],
  ['bracket read', "function Child(props: { value: string }) { return <p>{props['value']}</p> }"],
  ['rest member', 'function Child({ ...rest }: { value: string }) { return <p>{rest.value}</p> }'],
  ['default dependency', 'function Child({ value, label = value }: { value: string; label?: string }) { return <p>{label}</p> }'],
  ['pass-through', 'function Grand({ value }: { value: string }) { return <p>{value}</p> }\nfunction Child({ value }: { value: string }) { return <Grand value={value} /> }'],
  ['rename', 'function Child({ value: label }: { value: string }) { return <p>{label}</p> }'],
  ['loop and conditional', "function Child(props: { value: string }) { return <ul>{['row'].map(row => <li key={row}>{row && props.value}</li>)}</ul> }"],
] as const

test.each(childReadShapes)('refuses an unsupported caller value read through a %s', (_shape, declarations) => {
  const result = compile("return <Child value={props.word.split('-')[0]} />", declarations)
  expect(result.errors).toHaveLength(1)
  expect(result.errors[0]).toMatchObject({
    code: 'BF101',
    severity: 'error',
    loc: { file: 'parent.tsx', start: { line: 4 + declarations.split('\n').length, column: 16 } },
    message: expect.stringContaining("prop 'value' on <Child>"),
  })
})

test('attributes each server-read key of a props object independently', () => {
  const declarations = 'function Child(props: { value: string; title: string; unused: string }) { return <p>{props.value}{props.title}</p> }'
  const { errors } = compile("return <Child value={props.word.split('-')[0]}\n    title={props.word.split('-')[1]} unused={props.word.split('-')[2]} />", declarations)
  expect(errors.map(({ code, loc }) => [code, loc.start.line, loc.start.column])).toEqual([
    ['BF101', 5, 16],
    ['BF101', 6, 4],
  ])
})

test('a loop binding that shadows the props object does not read the caller key', () => {
  const declarations = "function Child(props: { value: string }) { return <ul>{[{ value: 'row' }].map(props => <li key={props.value}>{props.value}</li>)}</ul> }"
  expect(compile("return <Child value={props.word.split('-')[0]} />", declarations).errors).toEqual([])
})

test('constructor retains event-like context data and omits callbacks', () => {
  const source = `
'use client'
import { createContext, useContext } from '@barefootjs/client'
type Status = { onDuty: string; onSelect: number; onEnabled: boolean; onMeta: { label: string }; onItems: string[]; onChange: (n: number) => void; reset: () => void; getLabel: () => string }
const StatusContext = createContext<Status>({ onDuty: 'off', onSelect: 1, onEnabled: false, onMeta: { label: 'default' }, onItems: ['a'], onChange: n => {}, reset: () => {}, getLabel: () => 'idle' })
function Child() {
  const status = useContext(StatusContext)
  return <p>{status.onDuty}{status.onSelect}{status.onEnabled ? status.onMeta.label : status.onItems[0]}</p>
}
export function Parent() {
  const reset = () => {}
  return <div><StatusContext.Provider value={{ onDuty: 'on', onSelect: 2, onEnabled: true, onMeta: { label: 'live' }, onItems: ['b'], onChange: n => {}, reset, getLabel: () => 'live' }}><Child /></StatusContext.Provider><Child /></div>
}
`
  const result = compileFixtureJSX(source, 'context.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const types = result.files.filter(file => file.type === 'types').map(file => file.content).join('\n')
  for (const entry of ['"onDuty": "on"', '"onDuty": "off"', '"onSelect": 2', '"onEnabled": true', '"onMeta":', '"onItems":', '"getLabel": bf.EvalExpr(']) {
    expect(types).toContain(entry)
  }
  expect(types).not.toContain('"onChange":')
  expect(types).not.toContain('"reset":')
})

const eventChild = 'function Child({ onPick }: { onPick?: () => unknown }) { return <button onClick={onPick}>Pick</button> }'

test.each([
  ['nullish fallback', '', 'props.onPick ?? (() => {})'],
  ['logical fallback', '', 'props.onPick || (() => {})'],
  ['conditional', '', 'props.word ? props.onPick : (() => {})'],
  ['bound function', 'const pick = () => {}', 'pick.bind(null)'],
  ['function getter', 'const [pick] = createSignal(() => props.onPick)', 'pick()'],
  ['memo relaying a function getter', "const [pick] = createSignal(() => props.word ?? ''); const relay = createMemo(() => pick())", 'relay()'],
  ['function-valued initializer', 'const [pick] = createSignal(makePick())', 'pick()'],
  ['arbitrary call', '', 'makePick()'],
  ['custom split getter', 'const custom = { split: () => [() => {}] }; const [pick] = createSignal(custom.split()[0])', 'pick()'],
  ['opaque index', 'const callbacks = [() => {}]', 'callbacks[1n]'],
])('delivers an event-named %s on the client', (_shape, setup, expression) => {
  const result = compile(`${setup}
  return <Child onPick={${expression}} />`, `const makePick = () => () => {}
${eventChild}`)
  expect(result.errors).toEqual([])
  const types = result.files.find(file => file.type === 'types')?.content
  const childInput = types?.match(/NewChildProps\(ChildInput\{([\s\S]*?)\n\t\t\}\)/)?.[1]
  expect(childInput).toBeDefined()
  expect(childInput).not.toContain('OnPick:')
})

test.each([
  '"data"', '2', 'true', '1n', '`word: ${props.word}`', '{ label: "data" }', '{ [props.word]: "data" }', '[1]',
  'props.word.length + 1', 'props.word === "word"', '!props.word', 'true ? 1 : 2', 'false || "data"',
])('refuses provably data event-named input %s at the JSX prop', expression => {
  const { errors } = compile(`return <Child onDuty={${expression}} />`,
    'function Child(props: { onDuty: unknown }) { return <p>Pick</p> }')
  expect(errors).toMatchObject([{
    code: 'BF101',
    loc: { start: { line: 5, column: 16 } },
    message: expect.stringContaining('delivered once as a handler'),
  }])
})

// Go-only: the other template adapters and CSR do not deliver an event-named child input as data (known cross-adapter gap).
const typedEventChild = 'function Child({ onSelect }: { onSelect: string }) { return <p>{onSelect}</p> }'

test.each([
  ['props.word', 'props: { word: string }'],
  ['word', '{ word }: { word: string }'],
  ['props.count', 'props: { count: number }'],
  ['props.flag', 'props: { flag: boolean }'],
  ['props.mode', "props: { mode: 'a' | 'b' }"],
  ['props.items', 'props: { items: string[] }'],
  ['props.item', 'props: { item: Item }'],
  ["props.word.split('-')[0]", 'props: { word: string }'],
  ["props.word + 'x'", 'props: { word: string }'],
  ["props.word ?? 'x'", 'props: { word: string }'],
  ['((props.word as string)!)', 'props: { word: string }'],
] as const)('reports one BF101 at the event-named data prop for %s', (expression, signature) => {
  const { errors } = compile(`return <Child onSelect={${expression}} />`, `interface Item { label: string }
${typedEventChild}`, new GoTemplateAdapter(), signature)
  expect(errors).toMatchObject([{
    code: 'BF101',
    loc: { file: 'parent.tsx', start: { line: 6, column: 16 } },
    message: expect.stringContaining("Prop 'onSelect' on <Child> is an event-named child input"),
  }])
})

test('accepts the client escape for the event-named typed prop', () => {
  const { errors } = compile(
    'return <div>{/* @client */ props.word ? <Child onSelect={props.word} /> : null}</div>',
    typedEventChild,
  )
  expect(errors).toEqual([])
})

test.each([
  ['props.onPick', 'props: { onPick: () => void }'],
  ['props.onPick', 'props: { onPick?: () => void }'],
  ['props.pick', 'props: { pick: string | (() => void) }'],
  ['props.pick', 'props: { pick: any }'],
  ['pick', '{ pick }'],
  ['null', 'props: { onPick?: (() => void) | null }'],
  ['props.items.find(() => true)', 'props: { items: (() => void)[] }'],
  ['props.onPick ?? props.word', 'props: { word: string; onPick?: () => void }'],
] as const)('delivers %s from %s only on the client', (expression, signature) => {
  const { errors, files } = compile(`return <Child onPick={${expression}} />`, eventChild, new GoTemplateAdapter(), signature)
  expect(errors).toEqual([])
  const childInput = files.find(file => file.type === 'types')?.content
    .match(/NewChildProps\(ChildInput\{([\s\S]*?)\n\t\t\}\)/)?.[1]
  expect(childInput).toBeDefined()
  expect(childInput).not.toContain('OnPick:')
  expect(files.find(file => file.type === 'clientJs')?.content).toContain('onPick:')
})

test.each([
  ['{ label: string }[]', true],
  ['any[]', false],
] as const)('uses the loop row declaration %s to classify an event input', (rows, data) => {
  const { errors, files } = compile(
    'return <div>{props.rows.map(item => <Child key={item.label} onSelect={item.label} />)}</div>',
    typedEventChild, new GoTemplateAdapter(), `props: { rows: ${rows} }`,
  )
  expect(errors.map(({ code, loc, message }) => [code, loc.start.column, message])).toEqual(
    data ? [['BF101', 62, expect.stringContaining("Prop 'onSelect' on <Child>")]] : [],
  )
  if (!data) expect(files.find(file => file.type === 'clientJs')?.content).toContain('onSelect:')
})

test.each([
  'const value = createMemo(() => "data")',
  'const [seed] = createSignal("data"); const value = createMemo(() => seed())',
])('refuses a memo getter with a settled data value at the JSX prop (%s)', setup => {
  const { errors } = compile(`${setup}
  return <Child onPick={value()} />`, eventChild)
  expect(errors).toMatchObject([{
    code: 'BF101',
    loc: { start: { line: 6, column: 16 } },
    message: expect.stringContaining('delivered once as a handler'),
  }])
})

// Go-only: the other template adapters do not consistently support Object.keys on child props.
test('refuses an unsupported caller value at the JSX prop when the child enumerates props', () => {
  const adapter = new GoTemplateAdapter()
  // Register the child's read shape and compile the caller separately.
  registerFixtureSiblingShapes(adapter, {
    'Child.tsx': 'export function Child(props: { value: string }) { return <p>{Object.keys(props).join(",")}</p> }',
  })
  const { errors } = compileFixtureJSX(`import { Child } from './Child'
export function Parent(props: { word: string }) {
  return <Child value={props.word.split('-')[0]} />
}
`, 'parent.tsx', { adapter, siblingTemplatesRegistered: true })
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    code: 'BF101',
    severity: 'error',
    loc: { file: 'parent.tsx', start: { line: 3, column: 16 } },
    message: expect.stringContaining("prop 'value' on <Child>"),
  })
})

// Go-only: the other template adapters and CSR do not deliver an event-named child input as data (known cross-adapter gap)
test('refuses event-named string, number, and object data and accepts its neighboring callback', () => {
  const result = compile(
    `const [seed] = createSignal('on')
  return <div><Child onSelect={seed()} onDuty={2} onMeta={{ label: "live" }} onPick={() => console.log("pick")} /></div>`,
    `function Child({ onSelect, onDuty, onMeta, onPick }: { onSelect: string; onDuty: number; onMeta: { label: string }; onPick: () => void }) {
  return <button onClick={onPick}>{onSelect}|{onDuty}|{onMeta.label}</button>
}`,
  )
  expect(result.errors.map(({ code, loc, message }) => [code, loc.start.column, message])).toEqual([
    ['BF101', 21, expect.stringContaining('delivered once as a handler')],
    ['BF101', 39, expect.stringContaining('delivered once as a handler')],
    ['BF101', 50, expect.stringContaining('delivered once as a handler')],
  ])
})

// Go-only: the other template adapters and CSR do not deliver an event-named child input as data (known cross-adapter gap)
test('reports BF101 at the JSX prop for onSelect data and accepts an onSelect callback capturing that seed', () => {
  const seed = "const [seed] = createSignal(props.word.split('-')[0])"
  const data = compile(
    `${seed}
  return <Child onSelect={seed()} />`,
    'function Child({ onSelect }: { onSelect: string }) { return <p>{onSelect}</p> }',
  )
  expect(data.errors).toHaveLength(1)
  expect(data.errors[0]).toMatchObject({
    code: 'BF101',
    severity: 'error',
    loc: { file: 'parent.tsx', start: { line: 6, column: 16 } },
    message: expect.stringContaining('delivered once as a handler'),
  })

  const escaped = compile(
    `${seed}
  return <div>{/* @client */ props.word ? <Child onSelect={seed()} /> : null}</div>`,
    'function Child({ onSelect }: { onSelect: string }) { return <p>{onSelect}</p> }',
  )
  expect(escaped.errors).toEqual([])

  const callback = compile(
    `${seed}
  return <Child onSelect={() => console.log(seed())} />`,
    'function Child({ onSelect }: { onSelect: () => void }) { return <button onClick={onSelect}>Pick</button> }',
  )
  expect(callback.errors).toEqual([])
  const types = callback.files.find(file => file.type === 'types')?.content
  const clientJs = callback.files.find(file => file.type === 'clientJs')?.content
  const childInput = types?.match(/NewChildProps\(ChildInput\{([\s\S]*?)\n\t\t\}\)/)?.[1]
  expect(childInput).toBeDefined()
  expect(childInput).not.toContain('OnSelect:')
  expect(clientJs).toContain('onSelect: () => console.log(seed())')
})

const defaultChild = 'function Child({ value, label = value }: { value: string; label?: string | boolean | null }) { return <p>{label}</p> }'

test.each([
  ['label={props.label}', true],
  ['label={undefined}', true],
  ['label="override" {...props}', true],
  ['{...props} label="override"', false],
  ['label={null}', false],
  ['label', false],
] as const)('checks the default dependency at %s -> %s', (attrs, refused) => {
  const { errors } = compile(`return <Child value={props.word.split('-')[0]} ${attrs} />`, defaultChild)
  expect(errors.map(({ code, message, loc }) => [code, message, loc.start.column])).toEqual(
    refused ? [['BF101', expect.stringContaining("prop 'value'"), 16]] : [],
  )
})

test('settles an unsupported seed read only by a bypassed child default as unread', () => {
  const adapter = new GoTemplateAdapter()
  const { errors } = compile(`const [seed] = createSignal(props.word.split('-')[0])
  return <Child value={seed()} label="override" />`, defaultChild, adapter)
  expect(errors).toEqual([])
  expect(adapter.serverValueSettlements.get('Parent.signal:seed')?.outcome).toBe('unread')
})

test('retains a seed that is also read outside a bypassed child default', () => {
  const adapter = new GoTemplateAdapter()
  const { errors } = compile(`const [seed] = createSignal(props.word)
  return <div><Child value={seed()} label="override" /><p>{seed()}</p></div>`, defaultChild, adapter)
  expect(errors).toEqual([])
  expect(adapter.serverValueSettlements.get('Parent.signal:seed')?.outcome).toBe('lowered')
})

test('keeps a function-valued props member client-only', () => {
  const { errors } = compile('return <Child onPick={props.onPick} />',
    'function Child({ onPick }: { onPick?: () => void }) { return <button onClick={onPick}>Pick</button> }')
  expect(errors).toEqual([])
})


// Go-only: the other DSL adapters run the child's default for an explicit null.
test('renders the explicit null instead of the bypassed child default', async () => {
  const html = await renderGoTemplateComponent({
    adapter: new GoTemplateAdapter(),
    props: { word: 'first-second' },
    source: `
'use client'
function Child({ value, label = value }: { value: string; label?: string | null }) { return <p>{label ?? "empty"}</p> }

export function Parent(props: { word: string }) {
  return <div><Child value={props.word.split('-')[0]} label={null} /></div>
}
`,
  })
  expect(normalizeHTML(html)).toBe(normalizeHTML(`
    <div bf-s="test"><p bf-s="test_s0" bf="s1"><!--bf:s0-->empty<!--/--></p></div>
  `))
})
