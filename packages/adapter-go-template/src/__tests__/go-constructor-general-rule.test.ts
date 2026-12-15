import { expect, test } from 'bun:test'
import { compileFixtureJSX, registerFixtureSiblingShapes } from '../../../adapter-tests/src/harness-program'
import { GoTemplateAdapter } from '../adapter'

const compile = (body: string, declarations = '') => {
  const source = `'use client'
import { createMemo, createSignal } from '@barefootjs/client'
${declarations}
export function Parent(props: { word: string; key: 'a' | 'b' }) {
  ${body}
}
`
  return compileFixtureJSX(source, 'parent.tsx', { adapter: new GoTemplateAdapter() })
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

test('refuses an unsupported event-like prop read as ordinary child data', () => {
  const declarations = 'function Child(props: { onDuty: string }) { return <p>{props.onDuty}</p> }'
  const { errors } = compile("return <Child onDuty={props.word.split('-')[0]} />", declarations)
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    code: 'BF101',
    loc: { start: { line: 5, column: 16 } },
    message: expect.stringContaining("prop 'onDuty'"),
  })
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
test('passes event-named string, number, and object data to the Go child constructor and keeps its callback client-only', () => {
  const result = compile(
    `const [seed] = createSignal('on')
  return <div><Child onSelect={seed()} onDuty={2} onMeta={{ label: "live" }} onPick={() => console.log("pick")} /></div>`,
    `function Child({ onSelect, onDuty, onMeta, onPick }: { onSelect: string; onDuty: number; onMeta: { label: string }; onPick: () => void }) {
  return <button onClick={onPick}>{onSelect}|{onDuty}|{onMeta.label}</button>
}`,
  )
  expect(result.errors).toEqual([])
  const types = result.files.find(file => file.type === 'types')?.content
  const clientJs = result.files.find(file => file.type === 'clientJs')?.content
  const childInput = types?.match(/NewChildProps\(ChildInput\{([\s\S]*?)\n\t\t\}\)/)?.[1]
  expect(childInput).toContain('OnSelect: "on",')
  expect(childInput).toContain('OnDuty: 2,')
  expect(childInput).toContain('OnMeta: bf.Coerce(ChildInput{}.OnMeta, ChildOnMeta{Label: "live"}),')
  expect(childInput).not.toContain('OnPick:')
  expect(clientJs).toContain('onPick: () => console.log("pick")')
})

// Go-only: the other template adapters and CSR do not deliver an event-named child input as data (known cross-adapter gap)
test('reports BF101 at the unsupported seed declaration for onSelect data and accepts an onSelect callback capturing that seed', () => {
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
    loc: { file: 'parent.tsx', start: { line: 5, column: 8 } },
    message: expect.stringContaining("'seed'"),
  })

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
