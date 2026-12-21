import { expect, test } from 'bun:test'
import { compileJSX, type ComponentIR } from '../index'
import { computedConstContext, inlineComputedConsts } from '../adapters/computed-const'
import { TestAdapter } from '../adapters/test-adapter'
import { parseExpression, stringifyParsedExpr } from '../expression-parser'
import { evaluateSeeds, UNRESOLVED } from '../ssr-defaults'
import { resolveStaticLoopSource } from '../static-literal'

function component(source: string): ComponentIR {
  const result = compileJSX(source, 'C.tsx', { adapter: new TestAdapter(), outputIR: true })
  return JSON.parse(result.files.find(file => file.type === 'ir')!.content) as ComponentIR
}

test('settles date fields and record reductions before emitting render reads', () => {
  const { metadata } = component(`
    const COUNTS = { a: 2, b: 5 }
    export function C() {
      const day = new Date(2020, 1, 15).getDate()
      const month = new Date(2020, 0, 15).getMonth()
      const total = Object.values(COUNTS).reduce((sum, n) => sum + n, 0)
      return <p title={day}>{month}{total}</p>
    }
  `)
  expect(metadata.localConstants.filter(c => !c.isModule).map(c => c.renderValue)).toEqual(
    [15, 0, 7].map(value => expect.objectContaining({ kind: 'literal', value })),
  )
})

test('records unresolved date fields and imported helpers on server reads', () => {
  const { metadata } = component(`
    'use client'
    import { initialValue } from './values'
    export function C(props: { day: number }) {
      const dynamic = new Date(2020, 1, props.day).getDate()
      const now = new Date().getMonth()
      const imported = initialValue()
      const deferred = initialValue()
      return <p>{dynamic}{now}{imported}{/* @client */ deferred}</p>
    }
  `)
  expect(metadata.ssrSeedPlan?.refusals?.map(({ error }) => [error.code, error.message])).toEqual(
    ['dynamic', 'now', 'imported'].map(name => ['BF101', expect.stringContaining(`'${name}'`)]),
  )
})

test('inlines proven component const values into server reads', () => {
  const { metadata } = component(`
'use client'
import { createMemo } from '@barefootjs/client'
const ROWS = [{ id: 1 }, { id: 2 }]
const EMPTY = []
export function C() {
  const missing = (void 0) ?? 'a'
  const mapped = ROWS.map(() => false)
  const sep = '-'
  const filtered = ROWS.filter(row => row.id > 1).length
  const joined = EMPTY.map(() => 'unused').join(',')
  const zero = (void 'x') || 0
  const absent = void false
  const memo = createMemo(() => absent)
  const twice = createMemo(() => memo() ?? mapped.length)
  return <p>{missing}{mapped.length}{filtered}{joined}{zero}{twice()}</p>
}
`)
  const context = computedConstContext(metadata, name => name === 'zero')
  for (const [name, expected] of [
    ['missing', "'a'"], ['mapped', '[false, false]'], ['filtered', '1'], ['joined', "''"],
    ['absent', 'undefined'], ['zero', 'zero'],
  ]) {
    expect(stringifyParsedExpr(inlineComputedConsts(parseExpression(name), context))).toBe(stringifyParsedExpr(parseExpression(expected)))
  }
  expect([...evaluateSeeds(metadata, { strict: true }).memos]).toEqual([['memo', undefined], ['twice', 2]])
  expect(resolveStaticLoopSource(parseExpression('mapped'), metadata.localConstants)).toEqual([false, false])
  expect(resolveStaticLoopSource(parseExpression('mapped'), metadata.localConstants, {
    isNameShadowed: name => name === 'mapped',
  })).toBeNull()
  expect(inlineComputedConsts(parseExpression("mapped.join('-')"), context)).toEqual(parseExpression("'false-false'"))
  expect(inlineComputedConsts(parseExpression('mapped.join(sep)'), context)).toEqual(parseExpression("'false-false'"))
  const boundSeparator = computedConstContext(metadata, () => false, name => name === 'sep')
  expect(inlineComputedConsts(parseExpression('mapped.join(sep)'), boundSeparator)).toEqual(parseExpression("'false-false'"))
  const shadowedSeparator = computedConstContext(metadata, name => name === 'sep')
  expect(inlineComputedConsts(parseExpression('mapped.join(sep)'), shadowedSeparator).kind).toBe('unsupported')
})

test('records a BF101 for unproven component consts only when read on the server', () => {
  const { metadata } = component(`
'use client'
const ROWS = [1, 2]
export function C(props: { n?: number }) {
  const missing = (void props.n) ?? ''
  const mapped = ROWS.map(() => props.n)
  const deferred = (void props.n) || 0
  return <p>{missing}{mapped.length}{/* @client */ deferred}</p>
}
`)
  expect(metadata.ssrSeedPlan?.refusals?.map(({ error }) => [error.code, error.message])).toEqual([
    ['BF101', "The initializer of 'missing' has no provable static value"],
    ['BF101', "The initializer of 'mapped' has no provable static value"],
  ])
})

test.each([
  "const alias = values; alias.push('z')",
  "const alias = { values }; alias.values[0] = 'z'",
  "const alias = values; const operation = 'push' as const; alias[operation]('z')",
  'const mutate = (input: string[]) => input.push("z"); mutate(values)',
])('refuses render literals when a reference can be mutated: %s', mutation => {
  const { metadata } = component(`
'use client'
export function C() {
  const values = [1, 2].map(x => x + '')
  ${mutation}
  return <p>{values.length}</p>
}
`)
  expect(metadata.localConstants.find(c => c.name === 'values')?.renderValue?.kind).toBe('unsupported')
  expect(metadata.ssrSeedPlan?.refusals?.map(({ error }) => error.code)).toContain('BF101')
})

test('refuses a mapped reference when the original object is written through another binding', () => {
  const { metadata } = component(`
'use client'
const row = { label: 'a' }
export function C() {
  const values = [1, 2].map(() => row)
  const alias = row
  alias.label = 'z'
  return <p>{values[0].label}</p>
}
`)
  expect(metadata.localConstants.find(c => c.name === 'values')?.renderValue?.kind).toBe('unsupported')
  expect(metadata.ssrSeedPlan?.refusals?.map(({ error }) => error.code)).toContain('BF101')
})

test.each([
  'values[0] === ROWS',
  'values[0] !== ROWS',
  'Object.is(values[0], ROWS)',
  'alias === ROWS',
])('refuses to seed identity-sensitive reads: %s', comparison => {
  const { metadata } = component(`
'use client'
import { createMemo } from '@barefootjs/client'
const ROWS = [1, 2]
export function C() {
  const values = ROWS.map(() => ROWS)
  const alias = values[0]
  const same = createMemo(() => ${comparison})
  return <p>{same() ? 'yes' : 'no'}</p>
}
`)
  expect(metadata.localConstants.find(c => c.name === 'values')?.renderValue?.kind).toBe('unsupported')
  expect(evaluateSeeds(metadata, { strict: true }).memos.get('same')).toBe(UNRESOLVED)
  expect(metadata.ssrSeedPlan?.refusals?.map(({ error }) => error.code)).toContain('BF101')
})

test('CSR render literals keep undefined independent of local bindings', () => {
  const { files } = compileJSX(`
'use client'
export function C() {
  const undefined = 'real'
  const values = [1, 2].map(() => void 0)
  return <p>{undefined}:{values.join('-')}</p>
}
`, 'C.tsx', { adapter: new TestAdapter() })
  const client = files.find(file => file.type === 'clientJs')?.content
  const template = client?.split('\n').find(line => line.includes('template:'))
  expect(template).toContain('[void 0, void 0]')
})

test('scalar projections and callback bindings do not expose the proved reference', () => {
  const { metadata } = component(`
'use client'
import { createMemo } from '@barefootjs/client'
export function C(props: { rows: string[] }) {
  const values = [1, 2].map(x => x + '')
  const first = values[0]
  const same = createMemo(() => first === '1')
  const twice = createMemo(() => same() ? values.length : 0)
  return <p title={first}>{twice()}{props.rows.map(values => <span>{values === 'x' ? 'y' : ''}</span>)}</p>
}
`)
  expect(metadata.localConstants.find(c => c.name === 'values')?.renderValue?.kind).toBe('array-literal')
  expect(evaluateSeeds(metadata, { strict: true }).memos.get('twice')).toBe(2)
})
