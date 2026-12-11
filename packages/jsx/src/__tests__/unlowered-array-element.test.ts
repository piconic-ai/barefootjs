// Which declarations the server render reads hold an array literal with an
// element no template lowers (`refuseUnloweredArrayElements`, #3954), against
// IR built by the real pipeline. The rendered contract is pinned by the
// conformance fixtures `destructure-default-spread-*`.

import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { buildMetadata } from '../compiler'
import { parseExpression, stringifyParsedExpr } from '../expression-parser'
import { jsxToIR } from '../jsx-to-ir'
import { computedConstContext, inlineComputedConsts } from '../adapters/computed-const'
import { refuseUnloweredArrayElements } from '../adapters/unlowered-array-element'
import type { CompilerError, ComponentIR } from '../types'

function irFor(body: string): ComponentIR {
  const ctx = analyzeComponent(`
    'use client'
    import { createSignal, createMemo } from '@barefootjs/client'
    function Kid(props: { n?: number }) { return <b>{props.n}</b> }
    export function C(props: { b?: string[] }) {
      const { b = ['y'] } = props
      ${body}
    }
  `, 'C.tsx', 'C')
  return { version: '0.1', metadata: buildMetadata(ctx), root: jsxToIR(ctx)!, errors: [] }
}

/** The subject of each refusal, up to the shared wording. */
function refused(body: string): string[] {
  return errorsOf(body).map(e => e.message.slice(0, e.message.indexOf(' an array literal')))
}

function errorsOf(body: string): CompilerError[] {
  const errors: CompilerError[] = []
  refuseUnloweredArrayElements(irFor(body), { errors, componentName: 'C' })
  expect(errors.every(e => e.code === 'BF101')).toBe(true)
  return errors
}

/** The escape kinds each refusal claims. */
function escapes(body: string): string[][] {
  return errorsOf(body).map(e => (e.suggestion?.escape ?? []).map(x => x.kind))
}

describe('refuseUnloweredArrayElements', () => {
  test.each([
    ["[...b, 'z']", '[...b, "z"].length'],
    ["[[...b], 'z']", '[[...b], "z"].length'],
    ['[...b, ...b]', '[...b, ...b].length'],
  ])('prints the inlined %s in BF101 without the analyzer wrapper (#3982)', (initializer, expected) => {
    const ir = irFor(`const local = ${initializer}; return <p>{local.length}</p>`)
    const ctx = computedConstContext(ir.metadata, () => false)
    const text = stringifyParsedExpr(inlineComputedConsts(parseExpression('local.length'), ctx))
    expect(text).toBe(expected)
    expect(text).not.toContain('([')
  })

  test('a spread array the server render reads, through each kind of declaration', () => {
    expect(refused(`const local = [...b, 'z']; return <p>{local.length}</p>`)).toEqual([`'local' is initialized from`])
    // Refused at the const the memo reads, not again at the memo.
    expect(refused(`const local = [...b, 'z']; const n = createMemo(() => local.length); return <p>{n()}</p>`)).toEqual([
      `'local' is initialized from`,
    ])
    expect(refused(`const n = createMemo(() => [...b, 'z'].length); return <p>{n()}</p>`)).toEqual([`Memo 'n' computes`])
    expect(refused(`const [n] = createSignal([...b].length); return <p>{n()}</p>`)).toEqual([`Signal 'n' is seeded from`])
    expect(refused(`const local = [...b, 'z']; return <div><Kid n={local.length} /></div>`)).toEqual([`'local' is initialized from`])
  })

  test('only a declaration no child prop reads claims the /* @client */ escape', () => {
    expect(escapes(`const n = createMemo(() => [...b, 'z'].length); return <p>{n()}</p>`)).toEqual([['client-directive']])
    expect(escapes(`const local = [...b, 'z']; return <div><Kid n={local.length} /></div>`)).toEqual([[]])
    expect(escapes(`const local = [...b, 'z']; return <div>{local.length}<Kid n={local.length} /></div>`)).toEqual([[]])
  })

  test('a spread inside a callback the expression runs', () => {
    expect(refused(`const n = createMemo(() => b.map(x => [...b, x].length).join()); return <p>{n()}</p>`)).toEqual([`Memo 'n' computes`])
  })

  test('a read the server render does not perform is not refused', () => {
    expect(refused(`const local = [...b, 'z']; return <p>{/* @client */ local.length}</p>`)).toEqual([])
    expect(refused(`const n = createMemo(() => [...b, 'z'].length); return <p>{/* @client */ n()}</p>`)).toEqual([])
    expect(refused(`const local = [...b, 'z']; return <button onClick={() => console.log(local)}>x</button>`)).toEqual([])
    // A function stored in a literal const builds nothing until it is called.
    expect(refused(`const api = { label: 'x', add: (xs: string[]) => [...xs, 'z'] }; return <p>{api.label}</p>`)).toEqual([])
  })

  test('a module-scope declaration is out of scope', () => {
    const errors: CompilerError[] = []
    const ctx = analyzeComponent(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      const BASE = ['y']
      const ALL = [...BASE, 'z']
      export function C() {
        const n = createMemo(() => ALL.length)
        return <p>{n()}</p>
      }
    `, 'C.tsx', 'C')
    refuseUnloweredArrayElements({ version: '0.1', metadata: buildMetadata(ctx), root: jsxToIR(ctx)!, errors: [] }, { errors, componentName: 'C' })
    expect(errors).toEqual([])
  })

  test('a literal const method the expression calls is entered; a stored one is not', () => {
    expect(refused(`const api = { add: () => [...b, 'z'].length }; const n = createMemo(() => api.add()); return <p>{n()}</p>`)).toEqual([
      `Memo 'n' computes`,
    ])
    expect(refused(`const api = { add: () => [...b, 'z'].length }; const [n] = createSignal(api['add']()); return <p>{n()}</p>`)).toEqual([
      `Signal 'n' is seeded from`,
    ])
    expect(refused(`const api = { label: 'ok', add: () => [...b, 'z'].length }; const n = createMemo(() => api.label); return <p>{n()}</p>`)).toEqual([])
  })

  test('a position that builds the array in place or through a function it calls', () => {
    expect(refused(`const api = { add: () => [...b, 'z'].length }; return <p>{api.add()}</p>`)).toEqual([`This expression builds`])
    expect(refused(`const add = () => [...b, 'z'].length; return <p data-n={add()}>x</p>`)).toEqual([`This expression builds`])
    expect(escapes(`return <div><Kid n={[...b, 'z'].length} /></div>`)).toEqual([[]])
    expect(escapes(`const api = { add: () => [...b, 'z'].length }; return <p>{api.add()}</p>`)).toEqual([['client-directive']])
    expect(refused(`const api = { add: () => [...b, 'z'].length }; return <p>{/* @client */ api.add()}</p>`)).toEqual([])
  })

  test('a declaration only a stored function reads is not read', () => {
    expect(refused(`const local = [...b, 'z']; const api = { label: 'ok', add: () => local.length }; return <p>{api.label}</p>`)).toEqual([])
    expect(refused(`const local = [...b, 'z']; const api = { label: 'ok', add: () => local.length }; const n = createMemo(() => api.label); return <p>{n()}</p>`)).toEqual([])
    // Called, the method reads it.
    expect(refused(`const local = [...b, 'z']; const api = { add: () => local.length }; const n = createMemo(() => api.add()); return <p>{n()}</p>`)).toEqual([
      `'local' is initialized from`,
    ])
  })

  test('an array literal without a spread is not refused', () => {
    expect(refused(`const local = [b.length, 'z']; const n = createMemo(() => local.length); return <p>{n()}</p>`)).toEqual([])
  })
})
