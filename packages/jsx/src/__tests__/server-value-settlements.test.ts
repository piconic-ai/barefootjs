import { expect, test } from 'bun:test'
import { generateDerivedMemoSeed as bladeSeed } from '../../../adapter-blade/src/adapter/memo/seed'
import { generateDerivedMemoSeed as erbSeed } from '../../../adapter-erb/src/adapter/memo/seed'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX } from '../compiler'
import type { CompilerError, ComponentIR } from '../types'

const source = `'use client'
import { createSignal } from '@barefootjs/client'
export function Demo({ count }: { count: number }) {
  const [value] = createSignal(count + 1)
  return <p>{value()}</p>
}`

test('seed emission records lowering, rollback and the original retained refusal', () => {
  const adapter = new TestAdapter()
  const result = compileJSX(source, 'example.tsx', { adapter, outputIR: true })
  const ir: ComponentIR = JSON.parse(result.files.find(f => f.type === 'ir')!.content)
  const record = adapter.serverValueSettlements
  const key = 'Demo.signal:value'
  const errors: CompilerError[] = []
  bladeSeed({ convertExpressionToBlade: () => '$count + 1', errors }, ir, record)
  expect(record.get(key)?.outcome).toBe('lowered')

  const error: CompilerError = {
    code: 'BF101', severity: 'error', message: 'Unsupported seed',
    loc: { file: 'Demo.tsx', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
  }
  const refuse = () => {
    errors.push(error)
    return ''
  }
  bladeSeed({ convertExpressionToBlade: refuse, errors }, ir, record)
  expect(record.get(key)?.outcome).toBe('dropped')
  expect(errors).toHaveLength(0)

  erbSeed({ convertExpressionToRuby: refuse, errors }, ir, record)
  const entry = record.get(key)
  expect(entry?.outcome === 'refused' && entry.error).toBe(errors[0]!)
  expect(entry?.loc).toEqual(ir.metadata.signals[0]!.loc)
  expect(error.loc.file).toBe('Demo.tsx')

  compileJSX('export function Empty() { return <p/> }', 'empty.tsx', { adapter })
  expect(record.size).toBe(0)
})
