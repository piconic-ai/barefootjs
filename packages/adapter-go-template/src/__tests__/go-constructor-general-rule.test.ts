import { expect, test } from 'bun:test'
import { compileFixtureJSX } from '../../../adapter-tests/src/harness-program'
import { GoTemplateAdapter } from '../adapter'

const compile = (body: string, declarations = '') => {
  const source = `'use client'
import { createMemo, createSignal } from '@barefootjs/client'
${declarations}
export function Parent(props: { word: string; key: 'a' | 'b' }) {
  ${body}
}
`
  return compileFixtureJSX(source, 'parent.tsx', { adapter: new GoTemplateAdapter() })
}

const child = 'function Child({ value }: { value: string }) { return <p>{value}</p> }'

test.each([
  ['signal', "const [value] = createSignal(props.word.split('-').length)\n  return <p>{value()}</p>"],
  ['memo', "const value = createMemo(() => props.word.split('-').length)\n  return <p>{value()}</p>"],
  ['child prop', "return <Child value={props.word.split('-')[0]} />"],
])('reports one BF101 at an unsupported %s', (position, body) => {
  const errors = compile(body, position === 'child prop' ? child : '').errors
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    code: 'BF101',
    severity: 'error',
    loc: { file: 'parent.tsx', start: { line: 5, column: position === 'child prop' ? 16 : 8 } },
  })
})

test.each([
  ['signal', 'const [value] = createSignal(labels[props.key])\n  return <p>{value()}</p>'],
  ['memo', 'const value = createMemo(() => labels[props.key] ?? "missing")\n  return <p>{value()}</p>'],
  ['child prop', 'return <Child value={props.word.length > 1 ? "long" : "short"} />'],
])('evaluates a supported %s in the constructor', (position, body) => {
  const declarations = position === 'child prop' ? child : "const labels = { a: 'first', b: 'second' }"
  const result = compile(body, declarations)
  expect(result.errors).toEqual([])
  expect(result.files.find(file => file.type === 'types')?.content).toContain('Value: bf.')
  expect(result.files.find(file => file.type === 'types')?.content).toContain('bf.EvalExpr(')
})

test.each([
  ['signal', "const [value] = createSignal(props.word.split('-').length)\n  return <p>ready</p>", ''],
  ['memo', "const value = createMemo(() => props.word.split('-').length)\n  return <p>ready</p>", ''],
  ['child prop', "return <Child value={props.word.split('-')[0]} />", 'function Child({ value }: { value: string }) { return <p>ready</p> }'],
])('allows an unread %s', (_position, body, declarations) => {
  expect(compile(body, declarations).errors).toEqual([])
})
