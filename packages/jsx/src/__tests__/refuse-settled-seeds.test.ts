import { expect, test } from 'bun:test'
import { BladeAdapter } from '../../../adapter-blade/src/adapter'
import { GoTemplateAdapter } from '../../../adapter-go-template/src/adapter'
import { refuseSettledSeeds } from '../adapters/refuse-settled-seeds'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'
import { ServerValueSettlements } from '../server-value-settlements'
import { settleSsrSeedPlan } from '../ssr-seed-settlement'
import type { TemplateAdapter } from '../adapters/interface'
import type { CompilerError, ComponentIR } from '../types'

const adapters = [
  ['Blade', () => new BladeAdapter()],
  ['Go', () => new GoTemplateAdapter()],
] as const

const render = '<p>{value()}</p>'
const statementMemo = 'const value = createMemo(() => { let n = 0; n += props.n; return n })'

function compile(adapter: TemplateAdapter, declaration: string, jsx = render) {
  const source = `'use client'
import { createMemo, createSignal } from '@barefootjs/client'
const DATA = [{ id: 1 }]
function Child(props: { label: number }) { return <p>{props.label}</p> }
export function Demo(props: { n: number; rows: number[] }) {
  ${declaration}
  return ${jsx}
}`
  return compileJSX(source, 'Demo.tsx', { adapter }).errors.filter(error => error.code === 'BF101')
}

for (const [name, makeAdapter] of adapters) {
  test(`${name} reports one BF101 at a memo read only by a loop filter`, () => {
    const errors = compile(makeAdapter(),
      'const cutoff = createMemo(() => { let value = 1; value += props.n; return value })',
      '<ul>{props.rows.filter(row => row > cutoff()).map(row => <li key={row}>{row}</li>)}</ul>')
    expect(errors).toMatchObject([{
      severity: 'error',
      message: expect.stringContaining("Memo 'cutoff' requires statements"),
      loc: { file: 'Demo.tsx', start: { line: 6 } },
      suggestion: { escape: [{ kind: 'client-directive' }] },
    }])
  })

  test.each(['alias', '/* @client */ alias'])(`${name} reports a memo read through loop locals for label={%s}`, label => {
    const errors = compile(makeAdapter(), statementMemo,
      `<div>{props.rows.map(row => { const label = value() + row; const alias = label; return <Child key={row} label={${label}} /> })}</div>`)
    const memoErrors = errors.filter(error => error.loc.start.line === 6)
    expect(memoErrors).toMatchObject([{ message: expect.stringContaining("Memo 'value' requires statements") }])
    if (label === 'alias') {
      expect(memoErrors[0]!.suggestion?.message).toContain('compute the value in the backend')
      expect(memoErrors[0]!.suggestion?.escape).toBeUndefined()
    }
  })

  test.each([
    [statementMemo, /requires statements at render time/],
    ['const [value] = createSignal(readExternal(props.n) + offset)', /'readExternal', 'offset'/],
    ['const [value] = createSignal(new Date())', /\bnew\b/],
    ['const [value] = createSignal(typeof props.n)', /typeof/],
  ] as const)(`${name} reports one BF101 at %s`, (declaration, message) => {
    const errors = compile(makeAdapter(), declaration)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({
      severity: 'error',
      loc: { file: 'Demo.tsx', start: { line: 6 } },
    })
    expect(errors[0]!.message).toMatch(message)
    expect(errors[0]!.message).toMatch(/server render would show .* empty where JS shows/)
    expect(errors[0]!.suggestion?.escape).toEqual([{ kind: 'client-directive' }])
  })

  test(`${name} keeps one diagnostic when two checks refuse the same declaration`, () => {
    const errors = compile(makeAdapter(), 'let id = 0; const item = () => ({ id: ++id }); const [value] = createSignal([item()])', '<p>{value().length}</p>')
    expect(errors).toHaveLength(1)
    expect(errors[0]!.message).toContain('`++`')
  })

  test.each([
    '<Child label={alias} />',
    '<Child label={`Value: ${alias}`} />',
  ])(`${name} offers a backend prop for %s`, jsx => {
    const errors = compile(makeAdapter(), statementMemo + '; const alias = value()', jsx)
    expect(errors).toHaveLength(1)
    expect(errors[0]!.suggestion?.message).toContain('compute the value in the backend')
    expect(errors[0]!.suggestion?.escape).toBeUndefined()
  })

  test.each([
    [statementMemo, '<p>{/* @client */ value()}</p>'],
    ['const [value] = createSignal()', render],
    ['const [value] = createSignal(props.n ? DATA[0].id : 2)', '<button onClick={() => value()}>Read</button>'],
    ['const [value] = createSignal(undefined)', render],
    ['const value = createMemo(() => {})', render],
  ] as const)(`${name} accepts %s with %s`, (declaration, jsx) => {
    expect(compile(makeAdapter(), declaration, jsx)).toEqual([])
  })
}

function componentIR(source = 'export function Demo() { return <p /> }'): ComponentIR {
  const result = compileJSX(source, 'Demo.tsx', {
    adapter: new TestAdapter(),
    outputIR: true,
  })
  return JSON.parse(result.files.find(file => file.type === 'ir')!.content)
}

test('hand-built metadata can omit the settled plan', () => {
  const ir = componentIR()
  delete ir.metadata.ssrSeedPlan
  const errors: CompilerError[] = []
  refuseSettledSeeds(ir, { componentName: 'Demo', errors })
  expect(errors).toEqual([])
})

test('a missing declaration location falls back to the component', () => {
  const ir = componentIR()
  ir.metadata.ssrSeedPlan = { baseScope: [], steps: [
    { kind: 'refuse', name: 'value', origin: 'memo', reason: 'operator' },
  ] }
  const errors: CompilerError[] = []
  const sink = { componentName: 'Demo', errors }
  refuseSettledSeeds(ir, sink)
  expect(errors).toMatchObject([{ code: 'BF101', loc: ir.root.loc }])
  expect(errors[0]!.message).toContain('an operator no template can lower')
})

test('a checked diagnostic belongs to its plan step even when the step has no location', () => {
  const ir = componentIR(`'use client'
import { createMemo } from '@barefootjs/client'
export function Demo(props: { n: number }) {
  const value = createMemo(() => typeof props.n)
  return <p>{value()}</p>
}`)
  delete ir.metadata.ssrSeedPlan!.steps[0]!.loc
  settleSsrSeedPlan(ir)

  const errors: CompilerError[] = []
  const settlements = new ServerValueSettlements()
  refuseSettledSeeds(ir, { componentName: 'Demo', errors, settlements })
  expect(errors).toMatchObject([{
    code: 'BF101',
    loc: { file: 'Demo.tsx', start: { line: 4 } },
    message: "Memo 'value' computes an expression applying `typeof`, which no template lowers. " +
      "The server render would show 'value' empty where JS shows the computed value.",
  }])
  expect(settlements.get('Demo.memo:value')).toMatchObject({ outcome: 'refused', error: errors[0] })
})
