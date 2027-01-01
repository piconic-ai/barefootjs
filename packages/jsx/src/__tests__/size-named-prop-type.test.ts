/**
 * A prop named `size` or `length` is not a collection's count (#4255): a
 * signal or memo reading it bare is not typed a number when the prop's
 * declared type rules a number out.
 */
import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'

function seedTypes(prop: string, type: string): Array<string | undefined> {
  const ctx = analyzeComponent(
    `'use client'
import { createSignal, createMemo } from '@barefootjs/client'
export function C(props: { ${prop}${type} }) {
  const [a] = createSignal(props.${prop})
  const b = createMemo(() => props.${prop})
  return <p>{a()}{b()}</p>
}`,
    'C.tsx',
  )
  return [ctx.signals[0].type.primitive, ctx.memos[0].type.primitive]
}

describe('a prop named size or length', () => {
  for (const prop of ['size', 'length']) {
    for (const type of ['?: string', ': string', ": 'sm' | 'md'", ': string | null', '?: any']) {
      test(`${prop}${type} is not typed a number`, () => {
        expect(seedTypes(prop, type)).not.toContain('number')
      })
    }
    for (const type of ['?: number', ': number']) {
      test(`${prop}${type} stays a number`, () => {
        expect(seedTypes(prop, type)).toEqual(['number', 'number'])
      })
    }
  }
})
