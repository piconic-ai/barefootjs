/**
 * #4255: a value that only starts with an array literal is typed by what it
 * yields. Only a proven string, number or boolean replaces the `array` guess.
 */
import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'

function memoType(body: string): string {
  const { memos } = analyzeComponent(`
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function T() {
  const [a] = createSignal('k')
  const m = createMemo(() => ${body})
  return <p>{m()}</p>
}
`, 'T.tsx')
  const { type } = memos[0]
  return type.kind === 'primitive' ? type.primitive! : type.kind
}

describe('type of a value starting with an array literal', () => {
  test.each([
    ["['k'].includes(a()) ? 'y' : 'n'", 'string'],
    ["['k'].join('-') + '!'", 'string'],
    ["['y', 'z'].length + 1", 'number'],
    ["['k'].includes(a()) ? 1 : 2", 'number'],
    ["['k'].length > 1", 'boolean'],
    ["['k', a()]", 'array'],
    ["['k'].map(s => s)", 'array'],
    ["['k'].includes(a()) ? ['y'] : []", 'array'],
    ["['k'].length || a()", 'array'],
  ])('%s is %s', (body, expected) => {
    expect(memoType(body)).toBe(expected)
  })
})

function constType(init: string): string {
  const { localConstants } = analyzeComponent(`
export function T() {
  const show = ${init}
  return <p>{show}</p>
}
`, 'T.tsx')
  const type = localConstants.find(c => c.name === 'show')!.type!
  return type.kind === 'primitive' ? type.primitive! : type.kind
}

describe('type of a const starting with an array literal', () => {
  test.each([
    ["['x'].length > 0", 'boolean'],
    ["['x'].length + 1", 'number'],
    // A string const is a template variable nothing may declare.
    ["['x'].join('-') + '!'", 'array'],
    ["['x'].map(s => s)", 'array'],
  ])('%s is %s', (init, expected) => {
    expect(constType(init)).toBe(expected)
  })
})
