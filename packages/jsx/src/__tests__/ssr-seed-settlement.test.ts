import { expect, test } from 'bun:test'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'
import { seedRefusalErrors } from './seed-refusal-assertions'
import type { ComponentIR } from '../types'

function liveIR(body: string, jsx: string, preamble = ''): ComponentIR {
  const adapter = new TestAdapter()
  let captured: ComponentIR | undefined
  const generate = adapter.generate.bind(adapter)
  adapter.generate = (ir) => {
    if (ir.metadata.componentName === 'Demo') captured = ir
    return generate(ir)
  }
  const source = `'use client'
    import { createSignal, createMemo } from '@barefootjs/client'
    ${preamble}
    export function Demo(props: { label?: string; n: number; rows: number[]; onSelect?: () => void }) {
      ${body}
      return ${jsx}
    }`
  const result = compileJSX(source, 'Demo.tsx', { adapter })
  if (!captured) throw Error(JSON.stringify(result.errors))
  return captured
}

const unknownSignal = 'const [value] = createSignal(external())'
const render = '<p>{value()}</p>'
const cases = [
  { title: 'event handler', body: unknownSignal, jsx: '<button onClick={() => value()}>Read</button>', kind: 'unread' },
  { title: 'client directive', body: unknownSignal, jsx: '<p>{/* @client */ value()}</p>', kind: 'unread' },
  { title: 'module signal', preamble: '/* @client */ ' + unknownSignal, body: '', kind: 'unread' },
  { title: 'child prop', body: unknownSignal, jsx: '<Child label={value()} />', preamble: 'function Child(props: { label: string }) { return <p>{props.label}</p> }', kind: 'refuse', reason: 'unbound-name' },
  { title: 'event-named child prop with an opaque getter', body: unknownSignal, jsx: '<Child onSelect={value()} />', preamble: 'function Child({ onSelect }: { onSelect: unknown }) { return <p>Pick</p> }', kind: 'unread' },
  { title: 'event-named handler falling back to an arrow capturing a seed', body: unknownSignal, jsx: '<Child onSelect={props.onSelect ?? (() => value())} />', preamble: 'function Child({ onSelect }: { onSelect: () => void }) { return <button onClick={onSelect}>Pick</button> }', kind: 'unread' },
  { title: 'callback-valued child prop', body: unknownSignal + '; const handler = createMemo(() => () => value())', jsx: '<Child callback={handler()} />', preamble: 'function Child({ callback }: { callback: () => void }) { return <button onClick={callback}>Read</button> }', kind: 'unread' },
  { title: 'memo through const', body: 'const value = createMemo(() => external()); const alias = value()', jsx: '<p>{alias}</p>', kind: 'refuse', reason: 'unbound-name', origin: 'memo' },
  { title: 'static module number', preamble: 'const BASE = 42', body: 'const [value] = createSignal(BASE)', kind: 'static', value: 42 },
  { title: 'function-valued signal', body: 'const [value] = createSignal(() => 42)', kind: 'refuse', reason: 'unsupported-shape' },
  { title: 'memo calling a stored callback', body: "const value = createMemo(() => [() => false].map(fn => fn() ? 'yes' : 'no'))", origin: 'memo', kind: 'refuse', reason: 'unsupported-shape' },
  { title: 'memo storing a callback', body: "const value = createMemo(() => { const fn = () => c.x; return { label: 'ok', fn: () => c.x } }); const label = createMemo(() => value().label)", preamble: 'const c = { x: typeof [] }', jsx: '<p>{label()}</p>', origin: 'memo', kind: 'refuse', reason: 'statement-body' },
  { title: 'lossy nested value', preamble: 'const BASE = [-0]', body: 'const [value] = createSignal(BASE)', kind: 'refuse', reason: 'unbound-name' },
  { title: 'statement-bodied memo', body: 'const value = createMemo(() => { let n = 0; n += props.label?.length ?? 0; return n })', kind: 'refuse', reason: 'statement-body', origin: 'memo' },
  { title: 'date constructor', body: 'const [value] = createSignal(new Date())', kind: 'refuse', reason: 'unsupported-shape' },
  { title: 'operator', body: 'const [value] = createSignal(typeof props.label)', kind: 'refuse', reason: 'operator' },
  { title: 'local call', body: "function read(x = 'x') { return x }; const [value] = createSignal(read())", kind: 'refuse', reason: 'uninlinable-call' },
  { title: 'inherited member in seed', preamble: 'const REC = { x: 1 }', body: 'const [value] = createSignal(REC.toString)', kind: 'refuse', reason: 'inherited-const' },
  { title: 'array spread', body: 'const [value] = createSignal([...xs, 1])', kind: 'refuse', reason: 'array-element' },
  { title: 'unbound import or global', body: "const [value] = createSignal(ROWS.find(r => r.on)?.v ?? 'none')", kind: 'refuse', reason: 'unbound-name' },
]

test.each(cases)('$title', row => {
  const ir = liveIR(row.body, row.jsx ?? render, row.preamble)
  const origin = row.origin ?? 'signal'
  const loc = origin === 'memo' ? ir.metadata.memos[0]!.loc : ir.metadata.signals[0]!.loc
  expect(loc).toBeDefined()
  const expected = { name: 'value', origin, kind: row.kind, loc,
    ...(row.reason && { reason: row.reason }),
    ...(row.kind === 'static' && { value: row.value, serverRead: true }),
  }
  expect(ir.metadata.ssrSeedPlan?.steps.find(step => step.name === 'value')).toMatchObject(expected)
})

test.each([
  { expression: '[R.toString, typeof props.n]', reason: 'operator', diagnostic: 'inherited-const' },
  { expression: '[R.toString, [...props.rows]]', reason: 'array-element', diagnostic: 'inherited-const' },
  { expression: '[R.toString, read()]', reason: 'uninlinable-call', diagnostic: 'inherited-const' },
  { expression: '[typeof props.n, [...props.rows]]', reason: 'operator', diagnostic: 'operator' },
  { expression: '[read(), bad()]', setup: 'const bad = () => [...props.rows];', reason: 'uninlinable-call', diagnostic: 'uninlinable-call' },
  { expression: '[read(), bad()]', setup: 'const bad = () => [typeof props.n];', reason: 'operator', diagnostic: 'operator' },
])('settles overlapping refusals for $expression as $reason', ({ expression, setup = '', reason, diagnostic }) => {
  const ir = liveIR(
    `function read(x = 1) { return x }; ${setup} const value = createMemo(() => ${expression})`,
    render,
    'const R = { k: 1 }',
  )
  const plan = ir.metadata.ssrSeedPlan!
  const index = plan.steps.findIndex(step => step.name === 'value')
  expect(plan.steps[index]).toMatchObject({ origin: 'memo', kind: 'refuse', reason })
  expect(plan.refusals?.filter(refusal => refusal.step === index).map(refusal => refusal.reason)).toEqual([diagnostic])
})

test.each([
  { pass: 'iife', body: "const item = (() => { return 'x' })(); const [value] = createSignal(item)", jsx: render, name: 'item' },
  { pass: 'inherited-const', preamble: 'const REC = { x: 1 }', body: 'const item = REC.toString', jsx: '<p>{item}</p>', name: 'item' },
  { pass: 'prop-default', body: "const [seed] = createSignal('x'); const { label = seed() } = props", jsx: '<p>{label}</p>', name: 'label' },
] as const)('$pass outside the plan still reports at its declaration', row => {
  const ir = liveIR(row.body, row.jsx, row.preamble)
  const loc = ir.metadata.localConstants?.find(c => c.name === row.name)?.loc
  expect(loc).toBeDefined()
  const errors = seedRefusalErrors(ir, row.pass)
  expect(errors).toMatchObject([{ code: 'BF101', loc }])
  expect(ir.metadata.ssrSeedPlan?.steps.some(s => s.name === row.name)).toBe(false)
})

test('event-named getter data leaves the diagnostic at the input', () => {
  const ir = liveIR('const [value] = createSignal(props.label!.split("-")[0])',
    '<Child onSelect={value()} />', 'function Child({ onSelect }: { onSelect: string }) { return <p>{onSelect}</p> }')
  expect(ir.metadata.ssrSeedPlan?.steps).toMatchObject([{ name: 'value', kind: 'derived', serverRead: false }])
})

test('a derived seed records the server read', () => {
  const ir = liveIR('const [value] = createSignal(props.label)', render)
  expect(ir.metadata.ssrSeedPlan?.steps).toMatchObject([{ kind: 'derived', serverRead: true }])
  expect(ir.metadata).not.toHaveProperty('serverValueShadow')
})

const filterLoop = '<ul>{props.rows.filter(row => row > cutoff()).map(row => <li key={row}>{row}</li>)}</ul>'
const statementCutoff = 'const cutoff = createMemo(() => { let value = 1; value += props.n; return value })'

test.each([
  [statementCutoff, { kind: 'refuse', reason: 'statement-body' }],
  ['const cutoff = createMemo(() => props.n + 1)', { kind: 'derived', serverRead: true }],
  ['const cutoff = createMemo(() => 3)', { kind: 'static', value: 3, serverRead: true }],
])('settles a memo read only in a loop filter: %s', (declaration, expected) => {
  const ir = liveIR(declaration, filterLoop)
  expect(ir.metadata.ssrSeedPlan?.steps.find(step => step.name === 'cutoff')).toMatchObject(expected)
})

test('a filter parameter shadows a memo only inside the predicate', () => {
  const ir = liveIR(statementCutoff,
    '<ul>{props.rows.filter(cutoff => cutoff > 0).map(row => <li key={row}>{row}</li>)}</ul>')
  expect(ir.metadata.ssrSeedPlan?.steps.find(step => step.name === 'cutoff')).toMatchObject({ kind: 'unread' })
})

test.each(['header', 'children'])('settles a memo used in the JSX-valued %s prop', prop => {
  const ir = liveIR(statementCutoff, `<Child ${prop}={<span>{cutoff()}</span>} />`,
    "function Child(props: { header?: unknown; children?: unknown }) { return <div>{props.header}{props.children}</div> }")
  expect(ir.metadata.ssrSeedPlan?.steps.find(step => step.name === 'cutoff')).toMatchObject({
    kind: 'refuse', reason: 'statement-body',
  })
})

test('settles a memo used only as a child spread bag', () => {
  const ir = liveIR('const values = createMemo(() => { let n = 1; n += props.n; return { n } })',
    '<Child {...values()} />', 'function Child(props: { n: number }) { return <p>{props.n}</p> }')
  expect(ir.metadata.ssrSeedPlan?.steps.find(step => step.name === 'values')).toMatchObject({
    kind: 'refuse', reason: 'statement-body',
  })
})

test.each([
  '{ count: count(), onChange: () => { clientOnly() } }',
  '{ get: () => count(), onChange: () => { clientOnly() } }',
  '{ count: count(), change() { clientOnly() } }',
])('settles provider value reads in %s', value => {
  const ir = liveIR(
    'const count = createMemo(() => props.n + 1); const clientOnly = createMemo(() => external())',
    `<Ctx.Provider value={${value}}><p>Child</p></Ctx.Provider>`,
    "import { createContext } from '@barefootjs/client'; const Ctx = createContext({})",
  )
  const { steps } = ir.metadata.ssrSeedPlan!
  expect(steps.find(step => step.name === 'count')).toMatchObject({ kind: 'derived', serverRead: true })
  expect(steps.find(step => step.name === 'clientOnly')).toMatchObject({ kind: 'unread' })
})
