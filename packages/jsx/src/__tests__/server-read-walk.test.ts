// Which declarations a component's server render reads (`walkServerReads`),
// against IR built by the real pipeline. The refusals built on it are
// rendered by the conformance fixtures
// `signal-seed-const-from-uninlinable-local-function`,
// `signal-seed-wrapped-uninlinable-local-function` and
// `loop-row-named-like-uninlinable-memo`.

import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { buildMetadata } from '../compiler'
import { jsxToIR } from '../jsx-to-ir'
import { childReadFacts, childCallReadKeys, isKnownDefinedExpression } from '../child-server-reads'
import { parseExpression } from '../expression-parser'
import { walkServerReads } from '../server-read-walk'
import type { ComponentIR } from '../types'

const UNINLINABLE = 'function value() { const x = 1; return x }'

function irFor(body: string, signature = '', preamble = ''): ComponentIR {
  const ctx = analyzeComponent(`
    'use client'
    import { createSignal, createMemo } from '@barefootjs/client'
    function Child(props: { onPick?: () => void; f?: () => number }) { return <b>x</b> }
    ${preamble}
    export function C(${signature}) {
      ${body}
    }
  `, 'C.tsx', 'C')
  return { version: '0.1', metadata: buildMetadata(ctx), root: jsxToIR(ctx)!, errors: [] }
}

function readsOf(ir: ComponentIR): string[] {
  const out: string[] = []
  walkServerReads(ir, r => out.push(`${r.kind} ${r.name}@${r.scope}${r.refusedCalls.length ? ` !${r.refusedCalls.join(',')}` : ''}`))
  return out.sort()
}

function reads(body: string, signature = '', preamble = ''): string[] {
  return readsOf(irFor(body, signature, preamble))
}

describe('walkServerReads', () => {
  test('a declaration only a stored function captures is not read (#3954)', () => {
    expect(reads(`const local = ['y']
      const api = { label: 'ok', add: () => local.length }
      return <p>{api.label}</p>`)).toEqual(['const api@component'])
    expect(reads(`const local = ['y']
      const api = { label: 'ok', add: () => local.length }
      return <p>{api.add()}</p>`)).toEqual(['const api@component', 'const local@component'])
    expect(reads(`const local = ['y']
      const api = { add: () => local.length }
      const n = createMemo(() => api.add())
      return <p>{n()}</p>`)).toEqual(['const api@component', 'const local@component', 'memo n@component'])
  })

  test('a signal seeded from a const whose initializer calls an uninlinable function', () => {
    expect(reads(`${UNINLINABLE}
      const initial = value()
      const [n] = createSignal(initial)
      return <p>{n()}</p>`)).toEqual(['const initial@component !value', 'signal n@component'])
  })

  test('a signal seeded through an inlinable wrapper, a function declaration or an arrow const', () => {
    expect(reads(`${UNINLINABLE}
      function wrap() { return value() }
      const [n] = createSignal(wrap())
      return <p>{n()}</p>`)).toEqual(['function wrap@component !value', 'signal n@component'])
    expect(reads(`${UNINLINABLE}
      const wrap = () => value()
      const [n] = createSignal(wrap())
      return <p>{n()}</p>`)).toEqual(['function wrap@component !value', 'signal n@component'])
  })

  test('a memo of a memo reports the call on the memo that makes it', () => {
    expect(reads(`${UNINLINABLE}
      const a = createMemo(() => value())
      const b = createMemo(() => a() + 1)
      return <p>{b()}</p>`)).toEqual(['memo a@component !value', 'memo b@component'])
  })

  test('a loop row named like a memo is not a read of the memo', () => {
    expect(reads(`${UNINLINABLE}
      const n = createMemo(() => value())
      return <ul>{['row'].map(n => <li key={n} title={n}>{n}</li>)}</ul>`)).toEqual([])
  })

  test('a callback param and a preamble local named like a memo are not reads of it', () => {
    expect(reads(`${UNINLINABLE}
      const n = createMemo(() => value())
      return <p>{['a'].filter(n => n !== '').length}</p>`)).toEqual([])
    expect(reads(`${UNINLINABLE}
      const n = createMemo(() => value())
      return <ul>{['a'].map(item => { const n = item + '!'; return <li key={item}>{n}</li> })}</ul>`)).toEqual([])
  })

  test('the loop array is read outside the row', () => {
    expect(reads(`${UNINLINABLE}
      const n = createMemo(() => [value()])
      return <ul>{n().map(n => <li key={n}>{n}</li>)}</ul>`)).toEqual(['memo n@component !value'])
  })

  test('a /* @client */ read and an event handler prop read nothing', () => {
    expect(reads(`${UNINLINABLE}
      const initial = value()
      const [n] = createSignal(initial)
      const m = createMemo(() => value())
      return <p>{/* @client */ n()}{/* @client */ initial}<Child onPick={() => console.log(m())} /></p>`)).toEqual([])
  })

  test('a function passed on uncalled is not read', () => {
    expect(reads(`${UNINLINABLE}
      const wrap = () => value()
      return <p><Child f={wrap} /></p>`)).toEqual([])
  })

  test('a destructured prop named like a module function is the prop', () => {
    expect(reads(`const [n] = createSignal(value())
      return <p>{n()}</p>`, '{ value }: { value: () => number }', UNINLINABLE)).toEqual(['signal n@component'])
  })

  test("a module function's body reads the module's names, not the component's", () => {
    expect(reads(`${UNINLINABLE}
      const [n] = createSignal(outer())
      return <p>{n()}</p>`, '', 'function value() { return 1 } function outer() { return value() }'))
      .toEqual(['function outer@module', 'function value@module', 'signal n@component'])
  })

  test('a module const initialized by an uninlinable module function', () => {
    expect(reads(`const [n] = createSignal(initial)
      return <p>{n()}</p>`, '', `${UNINLINABLE}\nconst initial = value()`))
      .toEqual(['const initial@module !value', 'signal n@component'])
  })

  test('an IR that went through JSON, whose block-bodied memo has no tree, is walked', () => {
    const ir = irFor(`const [items] = createSignal([1, 2])
      const visible = createMemo(() => { const out = []; for (const i of items()) out.push(i); return out })
      return <p>{visible().length}</p>`)
    expect(readsOf(JSON.parse(JSON.stringify(ir)))).toContain('memo visible@component')
  })
})

function callProps(attrs: string) {
  const { root } = irFor(`return <Child ${attrs} />`)
  if (root.type !== 'component') throw new Error('Expected a child call')
  return root.props
}

test.each([
  ['"a"', true], ['1', true], ['false', true], ['null', true],
  ['`label ${x}`', true], ['({ a: x })', true], ['[x]', true],
  ['() => x', true], ['(function () { x(); x(); })', true],
  ['!x', true], ['typeof x', true], ['x + y', true], ['x === y', true],
  ['true ? null : 1', true], ['true ? undefined : 1', false],
  ['false || "fallback"', true], ['x || y', false], ['x ?? y', false], ['x && y', false],
  ['undefined', false], ['x', false], ['x.y', false], ['x()', false], ['x[y]', false],
  ['void x', false],
] as const)('known-defined expression %s -> %s', (source, defined) => {
  expect(isKnownDefinedExpression(parseExpression(source))).toBe(defined)
})

describe('child input reads', () => {
  test('tracks caller-facing default edges and stops the chain at a supplied key', () => {
    const facts = childReadFacts(irFor('return <p>{c}</p>',
      '{ a: input, b = input, c = b }: { a: string; b?: string; c?: string }'))
    expect(facts.template.keys).toEqual(new Set(['c']))
    expect(facts.defaults.get('c')?.keys).toEqual(new Set(['b']))
    expect(facts.defaults.get('b')?.keys).toEqual(new Set(['a']))
    expect(childCallReadKeys(facts, callProps('a="a" b="b"'))).toEqual(new Set(['b']))
    expect(childCallReadKeys(facts, callProps('a="a"'))).toEqual(new Set(['a']))
    expect(childCallReadKeys(facts, callProps('a="a" c="c" {...extra}'))).toEqual(new Set(['c', 'a']))
  })

  test('a dynamic rest read excludes explicitly destructured keys', () => {
    const facts = childReadFacts(irFor('return <p>{rest[pick]}</p>',
      '{ pick, skip, ...rest }: { pick: string; skip: string; [key: string]: string }'))
    expect(childCallReadKeys(facts, callProps('pick skip value'))).toEqual(new Set(['pick', 'value']))
    const body = childReadFacts(irFor('const { pick, skip, ...rest } = props; return <p>{rest[pick]}</p>',
      'props: { pick: string; skip: string; [key: string]: string }'))
    expect(childCallReadKeys(body, callProps('pick skip value'))).toEqual(new Set(['pick', 'value']))
  })

  test('enumeration and spread read the whole bag, while a literal index reads one key', () => {
    const props = 'props: { first: string; second: string }'
    const supplied = callProps('first second extra')
    expect(childCallReadKeys(childReadFacts(irFor('return <p>{Object.keys(props).join(",")}</p>', props)), supplied)).toEqual(new Set(['first', 'second', 'extra']))
    expect(childCallReadKeys(childReadFacts(irFor('return <p {...props} />', props)), supplied)).toEqual(new Set(['first', 'second', 'extra']))
    expect(childCallReadKeys(childReadFacts(irFor('return <p>{props["first"]}</p>', props)), supplied)).toEqual(new Set(['first']))
  })
})

test.each([
  ['label={props.label}', true], ['label={undefined}', true], ['label={null}', false],
  ['label={obj.label}', true], ['label="override"', false], ['label', false],
  ['{...extra} label="override"', false], ['label="override" {...extra}', true],
  ['label="override" {...{ other: 1 }}', false],
  ['label="override" {...{ label: undefined }}', true],
  ['{...{ ...extra, label: "override" }}', false],
  ['{...{ label: "override", ...extra }}', true],
] as const)('follows a default dependency with %s -> %s', (attrs, readsValue) => {
  const facts = childReadFacts(irFor('return <p>{label}</p>',
    '{ value, label = value }: { value: string; label?: string }'))
  expect(childCallReadKeys(facts, callProps(`value="first" ${attrs}`)).has('value')).toBe(readsValue)
})
