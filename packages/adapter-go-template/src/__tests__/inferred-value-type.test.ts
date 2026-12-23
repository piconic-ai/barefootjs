/**
 * go-template reads an untyped memo's inferred type for its field and its
 * lowering (#4159), so a guess that rendered correctly keeps both.
 */

import { expect, test } from 'bun:test'
import { compileFixtureJSX } from '@barefootjs/adapter-tests/harness-program'
import { GoTemplateAdapter } from '../adapter'

function compile(body: string) {
  return compileFixtureJSX(`
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function C(props: { m?: number }) {
  const [tags] = createSignal(['x', 'yyy'])
  const [word] = createSignal('w')
  const [flag] = createSignal(true)
  const [items] = createSignal([{ id: 'x', name: 'a' }])
${body}
  return <p>{v() ? 'y' : 'n'}</p>
}
`, 'component.tsx', { adapter: new GoTemplateAdapter() })
}

for (const [expression, goType] of [
  ['props.m + tags().length', 'float64'],
  ["tags().join(',') + word()", 'string'],
  ["flag() ? tags().join(',') : word()", 'string'],
  ["String(tags().join(','))", 'string'],
]) {
  test(`a memo of ${expression} keeps a ${goType} field`, () => {
    const result = compile(`  const v = createMemo(() => ${expression})`)
    expect(result.errors).toEqual([])
    const types = result.files.find(file => file.type === 'types')?.content ?? ''
    expect(types).toContain(`\tV ${goType} `)
  })
}

// The guess keeps the type checker from typing this memo as an array of
// objects, which go-template cannot compute in its constructor.
test('a mapped memo holding an .includes() is not refused', () => {
  const result = compile("  const v = createMemo(() => items().map(r => tags().includes(r.id) ? { ...r, name: 'sel' } : r))")
  expect(result.errors).toEqual([])
})

// A const typed a string is emitted as a template variable; nothing declares
// one for a value the adapter cannot lower, and the render fails on it.
for (const initializer of ["tags().filter(t => tags().includes(t)).join(', ')", "'n=' + tags().length"]) {
  test(`a local const of ${initializer} is not read as a field`, () => {
    const result = compileFixtureJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [tags] = createSignal(['x'])
  const label = ${initializer}
  return <p>{label}</p>
}
`, 'component.tsx', { adapter: new GoTemplateAdapter() })
    const template = result.files.find(file => file.type === 'markedTemplate')?.content ?? ''
    expect(template).toContain('<p')
    expect(template).not.toContain('.Label')
  })
}
