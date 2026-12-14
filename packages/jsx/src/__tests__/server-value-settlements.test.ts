import { expect, test } from 'bun:test'
import { generateDerivedMemoSeed as bladeSeed } from '../../../adapter-blade/src/adapter/memo/seed'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'
import type { CompilerError, ComponentIR } from '../types'

const source = `'use client'
import { createSignal } from '@barefootjs/client'
export function Demo({ count }: { count: number }) {
  const [value] = createSignal(count + 1)
  return <p>{value()}</p>
}`

const error: CompilerError = {
  code: 'BF101', severity: 'error', message: 'Unsupported seed',
  loc: { file: 'Demo.tsx', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
}

test('seed emission records lowering and the original retained refusal', () => {
  const adapter = new TestAdapter()
  const result = compileJSX(source, 'example.tsx', { adapter, outputIR: true })
  const ir: ComponentIR = JSON.parse(result.files.find(f => f.type === 'ir')!.content)
  const record = adapter.serverValueSettlements
  const key = 'Demo.signal:value'
  const errors: CompilerError[] = []
  bladeSeed({ convertExpressionToBlade: () => '$count + 1', errors }, ir, record)
  expect(record.get(key)?.outcome).toBe('lowered')

  const refuse = () => {
    errors.push(error)
    return ''
  }
  bladeSeed({ convertExpressionToBlade: refuse, errors }, ir, record)
  expect(errors).toEqual([{ ...error, loc: ir.metadata.signals[0]!.loc }])
  const entry = record.get(key)
  expect(entry?.outcome === 'refused' && entry.error).toBe(errors[0]!)
  expect(entry?.loc).toEqual(ir.metadata.signals[0]!.loc)
  expect(error.loc.file).toBe('Demo.tsx')

  compileJSX('export function Empty() { return <p/> }', 'empty.tsx', { adapter })
  expect(record.size).toBe(0)
})

test('recordLowering drops the partial assignment and retains BF101 for a widened step', () => {
  const adapter = new TestAdapter()
  const result = compileJSX(source, 'example.tsx', { adapter, outputIR: true })
  const ir: ComponentIR = JSON.parse(result.files.find(f => f.type === 'ir')!.content)
  const step = ir.metadata.ssrSeedPlan?.steps.find(step => step.kind === 'derived')
  if (!step) throw new Error('Expected a derived seed')
  const errors = [error, { ...error, message: 'Unsupported sibling expression' }]
  const record = adapter.serverValueSettlements

  const assignment = record.recordLowering('Demo', { ...step, widened: true }, 'partial', errors, 0)

  expect(assignment).toBe('')
  expect(errors).toEqual([{ ...error, loc: step.loc }])
  expect(record.get('Demo.signal:value')).toEqual({ outcome: 'refused', error: errors[0], loc: step.loc })
})
