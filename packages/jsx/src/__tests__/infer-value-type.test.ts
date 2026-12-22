/**
 * The type of an untyped signal seed, memo or const comes from the root of
 * its expression tree (#4159), not from a suffix or prefix of its text.
 */

import { describe, expect, test } from 'bun:test'
import { analyzeComponent } from '../analyzer.ts'

/** The inferred type of `createMemo(() => <body>)`, as `primitive` or `kind`. */
function memoType(body: string): string {
  const ctx = analyzeComponent(`'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function C(props: { n?: number; label?: string }) {
  const [tags] = createSignal(['x'])
  const v = createMemo(() => ${body})
  return <p>{v()}</p>
}
`, 'C.tsx')
  const { type } = ctx.memos[0]
  return type.primitive ?? type.kind
}

function typesOf(rows: Record<string, string>): void {
  for (const [body, expected] of Object.entries(rows)) {
    test(`${body} is ${expected}`, () => {
      expect(memoType(body)).toBe(expected)
    })
  }
}

describe('an accessor types an expression only as its root', () => {
  typesOf({
    'tags().length': 'number',
    'new Set(tags()).size': 'number',
    'tags()?.length': 'number',
    "tags().includes('x')": 'boolean',
    "tags().includes('x', 1)": 'boolean',
    "tags()?.includes('x')": 'boolean',
    "tags().some(t => t === 'x')": 'boolean',
    'tags().every(Boolean)': 'boolean',
    "tags().indexOf('x', 1)": 'number',
    "tags().join(',')": 'string',
    "tags().filter(t => tags().includes(t)).join('|')": 'string',
    "tags().join(',').split(',')": 'unknown',
    "String(tags().includes('x'))": 'unknown',
    'Math.max(1, tags().length)': 'unknown',
  })
})

describe('an operator ending in an accessor is typed by what its operands prove', () => {
  typesOf({
    "'n=' + tags().length": 'string',
    "'has=' + tags().includes('x')": 'string',
    'tags().length + tags().length': 'number',
    'props.n + tags().length': 'unknown',
    '(props.label ?? 0) + tags().length': 'unknown',
    'props.n - tags().length': 'number',
    '-tags().length': 'number',
    '!tags().length': 'boolean',
    "!tags().includes('x')": 'boolean',
    'props.n === tags().length': 'boolean',
    'typeof tags().length': 'unknown',
  })
})

describe('an operator ending in anything else stays untyped', () => {
  typesOf({
    'props.n * 2': 'unknown',
    'tags().length - 1': 'unknown',
    'props.n > 1': 'unknown',
    '!props.n': 'unknown',
    "props.n ? 'a' : 'b'": 'unknown',
    "'p-' + props.label": 'unknown',
    "tags().length + ':'": 'unknown',
    '(props.n ?? 1) * 2': 'unknown',
  })
})

describe('an operator ending in a string literal', () => {
  typesOf({
    "(props.label ?? 'a') + 'b'": 'string',
    "String(props.n ?? 'none') + '!'": 'string',
    "(props.label ?? 'h') === 'v' ? 'y' : 'n'": 'string',
    "'alpha'.includes(props.label) ? 'in' : 'out'": 'string',
    "['a'].includes(props.label) ? 'y' : 'n'": 'string',
    "[props.n && 'B'].join(', ') || 'None'": 'string',
    "props.label + 'b'": 'unknown',
    "'a' + props.label + 'b'": 'string',
    "'a' === 'b'": 'boolean',
    "'a' === props.label ? 'y' : 'n'": 'string',
  })
})

describe('an operator starting from an array literal', () => {
  typesOf({
    "['a', 'b'].length + 1": 'number',
    "['a'].length > 1 ? 'y' : 'n'": 'string',
  })
})

describe('a choice of two values', () => {
  typesOf({
    "props.n ? 'none' : tags().length": 'unknown',
    "props.n ? tags().length : 'none'": 'unknown',
    'props.n ? 0 : tags().length': 'number',
    'props.n ? props.n : tags().length': 'number',
    "props.label && tags().includes('x')": 'boolean',
    'props.n || tags().length': 'number',
    'props.n || 0': 'unknown',
    "props.n ? props.label : props.label ?? 'none'": 'string',
  })
})

describe('literals, array chains and the `??` fallback', () => {
  typesOf({
    '-5': 'number',
    '[1, 2].map(x => x)': 'array',
    '[1, 2].reduce((a, b) => a + b)': 'unknown',
    'props.n ?? 0': 'number',
    "props.label ?? ''": 'string',
    '(props.n ?? tags()).length': 'number',
  })
})
