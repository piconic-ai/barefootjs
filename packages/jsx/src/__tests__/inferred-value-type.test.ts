/**
 * The type of an untyped signal seed, memo body or const (#4159): guessed
 * from the ends of its text, and overridden only where the parsed tree proves
 * the value a string and the guess is a number or a boolean.
 */

import { describe, expect, test } from 'bun:test'
import { analyzeComponent } from '../analyzer.ts'

function analyze(body: string) {
  return analyzeComponent(`'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function C(props: { m?: number; items?: string[] }) {
  const [tags] = createSignal(['x'])
  const [word] = createSignal('w')
  const [flag] = createSignal(true)
${body}
  return <p>{String(flag())}{word()}{tags().length}{props.m}</p>
}
`, 'C.tsx')
}

const name = (type: { primitive?: string; kind: string } | null | undefined) => type?.primitive ?? type?.kind

/** The inferred type of `createMemo(() => <expression>)`. */
const memoType = (expression: string) => name(analyze(`  const v = createMemo(() => ${expression})`).memos[0].type)

function typesOf(rows: Record<string, string>): void {
  for (const [expression, expected] of Object.entries(rows)) {
    test(`${expression} is ${expected}`, () => {
      expect(memoType(expression)).toBe(expected)
    })
  }
}

describe('a proven string replaces a number or boolean guess', () => {
  typesOf({
    "'n=' + tags().length": 'string',
    "'has=' + tags().includes('x')": 'string',
    "tags().filter(t => tags().includes(t)).join('|')": 'string',
    "tags().filter(t => tags().some(u => u === t)).join('|')": 'string',
    "'p=' + tags().filter(t => tags().includes(t)).join('|')": 'string',
    "flag() ? '' : 'n=' + tags().length": 'string',
    "String(tags().filter(t => tags().includes(t)).join('|'))": 'string',
  })
})

describe('every other guess is kept', () => {
  typesOf({
    'tags().length': 'number',
    "tags().includes('x')": 'boolean',
    'props.m + tags().length': 'number',
    "tags().join(',') + word()": 'string',
    "flag() ? tags().join(',') : word()": 'string',
    "String(tags().join(','))": 'string',
    "!props.items ? undefined : props.items.includes('a')": 'boolean',
    "!tags() ? 'none' : tags().some(t => t === 'x')": 'boolean',
    "tags().length && tags().includes('x')": 'boolean',
    'props.items?.[0] ?? !word().length': 'number',
    "tags().filter(t => t.includes('x'))": 'boolean',
    "tags().map(t => tags().includes(t) ? t : 'y')": 'boolean',
  })
})

describe('the guess is kept wherever it is read', () => {
  test('a local function and a value const', () => {
    const { localConstants } = analyze(`  const has = () => tags().includes('x')
  const fixed = !tags() ? undefined : tags().includes('x')`)
    const typeOf = (constant: string) => name(localConstants.find(c => c.name === constant)?.type)
    expect(typeOf('has')).toBe('boolean')
    expect(typeOf('fixed')).toBe('boolean')
  })

  test('a block memo typed from its fold, with no type checker', () => {
    const { memos } = analyze(`  const a = createMemo(() => { const k = 'x'; return tags()?.includes(k) })
  const b = createMemo(() => { if (!flag()) return null; return tags().includes('x') })
  const c = createMemo(() => { if (!flag()) return 'none'; return 'n=' + tags().length })`)
    expect(memos.map(m => name(m.type))).toEqual(['boolean', 'boolean', 'string'])
  })
})
