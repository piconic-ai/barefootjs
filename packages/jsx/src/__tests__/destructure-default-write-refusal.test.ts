import { expect, test } from 'bun:test'
import { compileJSX } from '../index.ts'
import { TestAdapter } from '../adapters/test-adapter.ts'

function errorsOf(source: string) {
  return compileJSX(source, 'Defaults.tsx', { adapter: new TestAdapter() }).errors.filter(e => e.severity === 'error')
}

test.each([
  ['text', 'return <p>{c}</p>'],
  ['result of the assigning default', 'return <p>{b}</p>'],
  ['direct read of the target', 'return <p>{local}</p>'],
  ['attribute', 'return <p data-value={c} />'],
  ['condition', 'return <p>{c ? <b>yes</b> : <i>no</i>}</p>'],
  ['loop row', 'return <p>{[1].map(n => <b key={n}>{n + c}</b>)}</p>'],
  ['child prop', 'return <Child value={c} />'],
  ['memo', 'const m = createMemo(() => c); return <p>{m()}</p>'],
  ['memo of a memo', 'const m = createMemo(() => c); const n = createMemo(() => m()); return <p>{n()}</p>'],
])('refuses a destructure default write observed through %s', (_name, body) => {
  const errors = errorsOf(`
    'use client'
    import { createMemo } from '@barefootjs/client'
    import { Child } from './Child'
    export function Defaults(props: { a?: number; b?: number; c?: number }) {
      let { a: local = 1, b = (local = 2), c = local } = props
      ${body}
    }
  `)
  expect(errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    message: expect.stringContaining("A destructuring default writes 'local'"),
  }))
})

test.each([
  ['an earlier read without a write', 'a = 1, b = 0, c = a', 'return <p>{c}</p>'],
  ['a shadowed assignment', 'a = 1, b = ((a: number) => (a = 2))(0), c = a', 'return <p>{c}</p>'],
  ['a shadowed read', 'a = 1, b = (a = 2)', 'return <p>{[1].map(a => <b key={a}>{a}</b>)}</p>'],
])('accepts %s', (_name, pattern, body) => {
  expect(errorsOf(`
    export function Defaults(props: { a?: number; b?: number; c?: number }) {
      let { ${pattern} } = props
      ${body}
    }
  `)).toEqual([])
})

test('refuses when a parameter default reads an assigned earlier parameter', () => {
  const errors = errorsOf(`
    export function Defaults({ a: local = false, b = (local = true), c = local }: {
      a?: boolean; b?: boolean; c?: boolean
    }) {
      return <p>{c ? 'yes' : 'no'}</p>
    }
  `)
  expect(errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    message: expect.stringContaining("A destructuring default writes 'local'"),
  }))
})

test('refuses an earlier body default that would lose the written binding’s original default', () => {
  const errors = errorsOf(`
    export function Defaults(props: { a?: number; b?: number; c?: number }) {
      let { a = 1, c = a, b = (a = 2) } = props
      return <p>{c}</p>
    }
  `)
  expect(errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    message: expect.stringContaining("A destructuring default writes 'a'"),
  }))
})

test('accepts an earlier body default that reads a required prop binding', () => {
  expect(errorsOf(`
    export function Defaults(props: { a: number; b?: number; c?: number }) {
      let { a, c = a, b = (a = 2) } = props
      return <p>{c}</p>
    }
  `)).toEqual([])
})

test('accepts a parameter default that reads the original value before the assignment', () => {
  expect(errorsOf(`
    export function Defaults({ a = 1, c = a, b = (a = 2) }: { a?: number; b?: number; c?: number }) {
      return <p>{c}</p>
    }
  `)).toEqual([])
})

test.each([
  ['client slot', 'return <p>{/* @client */ c}</p>'],
  ['event snapshot', 'const saved = a; return <button onClick={() => console.log(saved)}>Read</button>'],
  ['effect', 'createEffect(() => console.log(c)); return <p>Ready</p>'],
])('accepts an ordered default write observed by a %s', (_name, body) => {
  expect(errorsOf(`
    'use client'
    import { createEffect } from '@barefootjs/client'
    export function Defaults(props: { a?: number; b?: number; c?: number }) {
      let { a = 1, b = (a = 2), c = a } = props
      ${body}
    }
  `)).toEqual([])
})

test.each([
  ['arrow', 'const assign = () => (a = 2)'],
  ['unreassigned let arrow', 'let assign = (() => (a = 2))'],
  ['function declaration', 'function assign() { a = 2; return a }'],
])('refuses a server read after a default calls a local %s', (_name, helper) => {
  const errors = errorsOf(`
    'use client'
    export function Defaults(props: { a?: number; b?: number; c?: number }) {
      ${helper}
      let { a = 1, b = assign(), c = a } = props
      return <p>{c}</p>
    }
  `)
  expect(errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    message: expect.stringContaining("A destructuring default writes 'a'"),
  }))
})

test('refuses a client snapshot whose writer sorts after it', () => {
  const errors = errorsOf(`
    'use client'
    export function Defaults(props: { a?: number; b?: number }) {
      let { a = 1, b = (a = value()) } = props
      const saved = a
      function value() { return a + 1 }
      return <button onClick={() => console.log(saved)}>Read</button>
    }
  `)
  expect(errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    message: expect.stringContaining("A destructuring default writes 'a'"),
  }))
})

test.each([
  ['a module helper', 'let a = 0; function assign() { return (a = 2) }', '', 'assign()'],
  ['an alias', '', 'const write = () => (a = 2); const assign = write', 'assign()'],
  ['a shadowed helper', '', 'const assign = () => (a = 2)', '((assign: () => number) => assign())(() => 0)'],
  ['a shadowed target', '', 'const assign = (a = 0) => (a = 2)', 'assign()'],
])('does not attribute writes through %s to the pattern', (_name, module, helper, call) => {
  expect(errorsOf(`
    'use client'
    ${module}
    export function Defaults(props: { a?: number; b?: number; c?: number }) {
      ${helper}
      let { a = 1, b = ${call}, c = a } = props
      return <p>{c}</p>
    }
  `)).toEqual([])
})

test.each(['b', 'c', 'saved'])('refuses a client read of %s when the parameter write does not run in init', value => {
  const errors = errorsOf(`
    'use client'
    export function Defaults({ a = 1, b = (a = 2), c = a }: { a?: number; b?: number; c?: number }) {
      const saved = c
      return <p>{/* @client */ ${value}}</p>
    }
  `)
  expect(errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    message: expect.stringContaining("A destructuring default writes 'a'"),
  }))
})

test('accepts an inline parameter default that reads before the omitted write', () => {
  expect(errorsOf(`
    'use client'
    export function Defaults({ a = 1, c = a, b = (a = 2) }: { a?: number; b?: number; c?: number }) {
      return <p>{/* @client */ c}</p>
    }
  `)).toEqual([])
})

test.each([
  ['a later client default', '<p>{/* @client */ c}</p>'],
  ['a shadowed loop read', '<p>{[0].map(c => <b key={c}>{c}</b>)}</p>'],
])('preserves the helper default order with %s', (_name, markup) => {
  expect(errorsOf(`
    'use client'
    export function Defaults(props: { a?: number; b?: number; c?: number }) {
      const assign = () => (a = 2)
      let { a = 1, b = assign(), c = a } = props
      return ${markup}
    }
  `)).toEqual([])
})

test.each([
  ['a direct call', 'value()', '', ''],
  ['a transitive call', 'read()', '', 'function read() { return value() }'],
  ['an alias', 'read()', 'const read = value', ''],
  ['a function expression', 'read()', 'const read = function () { return value() }', ''],
  ['a callback argument', '((fn: () => number) => fn())(value)', '', ''],
  ['an object member', 'box.read()', 'const box = { read: () => value() }', ''],
])('refuses a writing default when %s reaches a helper emitted too late', (_name, call, before, after) => {
  const errors = errorsOf(`
    'use client'
    export function Defaults(props: { a?: number; b?: number; c?: number; flag?: boolean }) {
      ${before}
      let { a = 1, b = (a = ${call}), c = a } = props
      ${after}
      function value() { return props.flag ? c : 2 }
      return <p>{/* @client */ c}</p>
    }
  `)
  expect(errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    message: expect.stringContaining("A destructuring default writes 'a'"),
  }))
})

test('accepts a default that stores a closure without reading its helper in init', () => {
  expect(errorsOf(`
    'use client'
    export function Defaults(props: { a?: number; b?: () => number; c?: number; flag?: boolean }) {
      let { a = 1, b = (a = 2, () => value()), c = a } = props
      function value() { return props.flag ? c : 2 }
      return <p>{/* @client */ c}</p>
    }
  `)).toEqual([])
})

test('accepts a writing default when dependency ordering puts the later helper before the call', () => {
  expect(errorsOf(`
    'use client'
    export function Defaults(props: { a?: number; b?: number; c?: number; flag?: boolean }) {
      let { a = 1, b = (a = value()), c = a } = props
      function value() { return props.flag ? a : 2 }
      return <p>{/* @client */ c}</p>
    }
  `)).toEqual([])
})
