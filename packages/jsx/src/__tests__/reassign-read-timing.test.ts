import { expect, test } from 'bun:test'
import { TestAdapter } from '../adapters/test-adapter.ts'
import { foldRenderReassignmentsInSource } from '../fold-render-reassignments.ts'
import { compileJSX } from '../index.ts'

const source = (body: string, markup: string) => `'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function Timing(props: { value?: number; x?: number }) {
  ${body}
  return ${markup}
}`

const compile = (text: string) => compileJSX(text, 'Timing.tsx', { adapter: new TestAdapter() })

test('constant reads keep the version at each declaration', () => {
  const text = source(`let { value: x = 1 } = props
  const before = x
  x = x + 1
  const between = x
  x = x + 1
  const after = x`, '<p>{before}/{between}/{after}</p>')
  expect(compile(text).errors).toEqual([])
  expect(foldRenderReassignmentsInSource(text, 'Timing.tsx')).toMatch(
    /const before = x\n[\s\S]*const between = x_1\n[\s\S]*const after = x_2\n/,
  )
})

test('client signal seeds and memos run in declaration order around a write', () => {
  const text = source(`let { value: x = 1 } = props
  const earlyMemo = createMemo(() => x); const [earlySeed] = createSignal(x); x = x + 1
  const [lateSeed] = createSignal(x); const lateMemo = createMemo(() => x)
  `, '<button onClick={() => console.log(earlySeed(), earlyMemo(), lateSeed(), lateMemo())}>read</button>')
  const result = compile(text)
  expect(result.errors).toEqual([])
  const js = result.files.find(file => file.type === 'clientJs')!.content
  expect(js).toMatch(/const earlyMemo[^\n]*\n\s*const \[earlySeed[^\n]*\n\s*const x_1[^\n]*\n\s*const \[lateSeed[^\n]*\n\s*const lateMemo/)
})

test('an aliased closure reads the version in effect at each call', () => {
  const text = source(`let x = 1
  const box = { read: () => x }
  const alias = box
  const before = alias.read()
  x = 2
  const after = alias.read()`, '<p>{before}/{after}</p>')
  expect(compile(text).errors).toEqual([])
  const folded = foldRenderReassignmentsInSource(text, 'Timing.tsx')
  expect(folded).toMatch(/const before = \(x\)[\s\S]*const x_1 = 2;[\s\S]*const after = \(x_1\)/)
})

test('a shadowed parameter retains its own value', () => {
  const text = source(`let { value: x = 1 } = props
  const before = x
  const shadowed = (x: number) => x
  x = 2
  const after = x`, '<button onClick={() => console.log(shadowed(42))}>{before}/{after}</button>')
  expect(compile(text).errors).toEqual([])
  expect(foldRenderReassignmentsInSource(text, 'Timing.tsx')).toContain('(x: number) => x')
})

test.each(['{ x: local = 1, value }', '{ x: local = 1, ...rest }', '{ x }'])(
  'retains BF101 for an unsupported snapshot pattern %s',
  pattern => {
    const target = pattern === '{ x }' ? 'x' : 'local'
    const text = source(`let ${pattern} = props; const before = ${target}; ${target} = 2; const after = ${target}`, '<p>{before}/{after}</p>')
    expect(compile(text).errors).toContainEqual(expect.objectContaining({ code: 'BF101' }))
  },
)

test.each(['invoke(read)', 'save({ read })'])('preserves BF101 for %s', unknownCall => {
  const text = source(`let x = 1
  const read = () => x
  ${unknownCall}
  x = 2
  const after = read()`, '<p>{after}</p>')
  expect(foldRenderReassignmentsInSource(text, 'Timing.tsx')).toBeNull()
  expect(compile(text).errors).toContainEqual(expect.objectContaining({ code: 'BF101' }))
})
