import { expect, test } from 'bun:test'
import { compileJSX, type ComponentIR } from '../index'
import { computedConstContext, inlineComputedConsts } from '../adapters/computed-const'
import { TestAdapter } from '../adapters/test-adapter'
import { parseExpression, stringifyParsedExpr } from '../expression-parser'
import { evaluateSeeds } from '../ssr-defaults'
import { resolveStaticLoopSource } from '../static-literal'

function component(source: string): ComponentIR {
  const result = compileJSX(source, 'C.tsx', { adapter: new TestAdapter(), outputIR: true })
  return JSON.parse(result.files.find(file => file.type === 'ir')!.content) as ComponentIR
}

test('inlines proven component const values into server reads', () => {
  const { metadata } = component(`
'use client'
import { createMemo } from '@barefootjs/client'
const ROWS = [{ id: 1 }, { id: 2 }]
const EMPTY = []
export function C() {
  const missing = (void 0) ?? 'a'
  const mapped = ROWS.map(() => false)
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
