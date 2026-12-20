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
