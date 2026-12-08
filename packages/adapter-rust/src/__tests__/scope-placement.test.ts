/**
 * How a prop that selects a callback is spelled (`callbackMarkEntry`): the
 * template it makes must stay small however many guards the caller wrote.
 */

import { describe, test, expect } from 'bun:test'
import type { IRComponent, ParsedExpr } from '@barefootjs/jsx'
import { callbackMarkEntry, markCallbackProps } from '../adapter/scope-placement'

const id = (name: string): ParsedExpr => ({ kind: 'identifier', name })
const and = (left: ParsedExpr, right: ParsedExpr): ParsedExpr => ({ kind: 'logical', op: '&&', left, right })

const spelled = (parsed: ParsedExpr): string => {
  const comp = { props: [{ name: 'onPick', value: { kind: 'expression', expr: '', parsed } }] } as unknown as IRComponent
  const marked = markCallbackProps(comp, new Set(['handler']), () => false).props[0]!
  const text = (node: ParsedExpr): string => (node.kind === 'identifier' ? node.name : '?')
  const entry = callbackMarkEntry('onPick', marked.value, new Set(['handler']), () => false, { test: text, value: text })
  if (entry === null) throw new Error('the prop was not recognized as a callback')
  return entry
}

describe('callbackMarkEntry', () => {
  test('a guard chain on a callback is spelled once per guard, not once per nesting', () => {
    const guards = (n: number): ParsedExpr => {
      let chain: ParsedExpr = id('handler')
      for (let i = 0; i < n; i++) chain = and(chain, id(`flag${i}`))
      return { kind: 'conditional', test: chain, consequent: id('handler'), alternate: id('undefined') }
    }

    expect(spelled(guards(14)).length).toBeLessThan(spelled(guards(7)).length * 3)
    expect(spelled(guards(14)).length).toBeLessThan(2000)
  })

  test('a callback selected by a guard is the mark and the other branch is the guard', () => {
    const entry = spelled({ kind: 'conditional', test: id('flag'), consequent: id('handler'), alternate: id('other') })

    expect(entry).toBe("'onPick': (bf.callback_mark() if flag else other)")
  })
})
