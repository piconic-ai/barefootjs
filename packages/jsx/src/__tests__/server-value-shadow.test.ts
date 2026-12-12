import { expect, test } from 'bun:test'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'
import { computeServerValueShadow } from '../server-value-shadow'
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
    export function Demo(props: { label?: string }) {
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
  { title: 'child prop', body: unknownSignal, jsx: '<Child label={value()} />', preamble: 'function Child(props: { label: string }) { return <p>{props.label}</p> }', kind: 'refuse', reason: 'unresolved' },
  { title: 'memo through const', body: 'const value = createMemo(() => external()); const alias = value()', jsx: '<p>{alias}</p>', kind: 'refuse', reason: 'unresolved', origin: 'memo' },
  { title: 'static module number', preamble: 'const BASE = 42', body: 'const [value] = createSignal(BASE)', kind: 'static', value: 42 },
  { title: 'function-valued signal', body: 'const [value] = createSignal(() => 42)', kind: 'refuse', reason: 'unresolved' },
  { title: 'memo calling a stored callback', body: "const value = createMemo(() => [() => false].map(fn => fn() ? 'yes' : 'no'))", origin: 'memo', kind: 'refuse', reason: 'unresolved' },
  { title: 'memo storing a callback', body: "const value = createMemo(() => { const fn = () => c.x; return { label: 'ok', fn: () => c.x } }); const label = createMemo(() => value().label)", preamble: 'const c = { x: typeof [] }', jsx: '<p>{label()}</p>', origin: 'memo', kind: 'refuse', reason: 'unresolved' },
  { title: 'lossy nested value', preamble: 'const BASE = [-0]', body: 'const [value] = createSignal(BASE)', kind: 'refuse', reason: 'unresolved' },
  { title: 'operator', body: 'const [value] = createSignal(typeof props.label)', kind: 'refuse', reason: 'operator' },
  { title: 'local call', body: "function read(x = 'x') { return x }; const [value] = createSignal(read())", kind: 'refuse', reason: 'uninlinable-call' },
  { title: 'inherited member in seed', preamble: 'const REC = { x: 1 }', body: 'const [value] = createSignal(REC.toString)', kind: 'refuse', reason: 'inherited-const' },
  { title: 'array spread', body: 'const [value] = createSignal([...xs, 1])', kind: 'refuse', reason: 'array-element' },
  { title: 'unresolved', body: "const [value] = createSignal(ROWS.find(r => r.on)?.v ?? 'none')", kind: 'refuse', reason: 'unresolved' },
]

test.each(cases)('$title', row => {
  const ir = liveIR(row.body, row.jsx ?? render, row.preamble)
  const result = computeServerValueShadow(ir)
  const origin = row.origin ?? 'signal'
  const loc = origin === 'memo' ? ir.metadata.memos[0].loc : ir.metadata.signals[0].loc
  if (row.kind === 'static') {
    expect(ir.metadata.ssrSeedPlan?.steps).toContainEqual({ kind: 'static', name: 'value', origin, value: row.value, serverRead: true, loc })
    expect(result.steps).toEqual([])
    expect(ir.metadata.serverValueShadow).toBeUndefined()
    return
  }
  const expected = { cause: ir.metadata.ssrSeedPlan?.steps.find(s => s.kind === 'opaque')?.cause, name: 'value', origin, kind: row.kind, ...(row.reason && { reason: row.reason, loc }) }
  expect(result).toEqual({ steps: [expected], unmatchedRefusals: [] })
  expect(ir.metadata.serverValueShadow).toEqual(result.steps)
})

test.each([
  { pass: 'iife', body: "const item = (() => { return 'x' })(); const [value] = createSignal(item)", jsx: render, name: 'item' },
  { pass: 'inherited-const', preamble: 'const REC = { x: 1 }', body: 'const item = REC.toString', jsx: '<p>{item}</p>', name: 'item' },
  { pass: 'prop-default', body: "const [seed] = createSignal('x'); const { label = seed() } = props", jsx: '<p>{label}</p>', name: 'label' },
])('$pass outside the plan', row => {
  const ir = liveIR(row.body, row.jsx, row.preamble)
  const { steps, unmatchedRefusals } = computeServerValueShadow(ir)
  const loc = ir.metadata.localConstants?.find(c => c.name === row.name)?.loc
  expect(loc).toBeDefined()
  expect(unmatchedRefusals).toEqual([{ pass: row.pass, loc }])
  expect(steps.some(s => s.name === row.name)).toBe(false)
  expect(ir.metadata.serverValueShadow).toEqual(steps.length ? steps : undefined)
})

test('derived seed alone omits the field', () => {
  const ir = liveIR('const [value] = createSignal(1)', render)
  expect(computeServerValueShadow(ir)).toEqual({ steps: [], unmatchedRefusals: [] })
  expect(ir.metadata).not.toHaveProperty('serverValueShadow')
})

test.each([
  'unsupported-shape', 'unanalyzable-free-set', 'out-of-scope-free',
  'empty-init', 'block-body', 'elided-getter',
] as const)('preserves the plan cause %s', cause => {
  const ir = liveIR(unknownSignal, render)
  ir.metadata.ssrSeedPlan = { baseScope: [], steps: [{ kind: 'opaque', origin: 'signal', name: 'value', cause }] }
  expect(computeServerValueShadow(ir).steps[0]).toMatchObject({ kind: 'refuse', cause })
})
