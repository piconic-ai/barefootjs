import { expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { fixture as array } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-array'
import { fixture as inline } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-inline'
import { fixture as named } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-named'
import { fixture as untyped } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-untyped'
import { GoTemplateAdapter } from '../adapter'

const mapSeed = 'map[string]interface{}{"n": 3, "items": []interface{}{map[string]interface{}{"n": 7}, map[string]interface{}{"n": 8}}}'
const mapReads = ['bf_get .Entry "n"', 'bf_get .First "n"', 'bf_get .Second "n"']
const mapLoop = [':= bf_get .Second "items"}}', 'bf_get . "n"']
const objectChild = 'Value: bf.Coerce(ChildInput{}.Value, ChildValue{N: 3, Items: []ChildValueItemsItem{ChildValueItemsItem{N: 7}, ChildValueItemsItem{N: 8}}}),'

const cases = [
  {
    fixture: named,
    sourceField: 'Entry',
    goType: 'Entry',
    seed: 'Entry{N: 3, Items: []EntryItemsItem{EntryItemsItem{N: 7}, EntryItemsItem{N: 8}}}',
    reads: ['.Entry.N', '.First.N', '.Second.N'],
    range: [':= .Second.Items}}', 'bf_text .N'],
    child: objectChild,
  },
  {
    fixture: inline,
    sourceField: 'Entry',
    goType: 'map[string]interface{}',
    seed: mapSeed,
    reads: mapReads,
    range: mapLoop,
    child: objectChild,
  },
  {
    fixture: untyped,
    sourceField: 'Entry',
    goType: 'interface{}',
    seed: mapSeed,
    reads: mapReads,
    range: mapLoop,
    child: objectChild,
  },
  {
    fixture: array,
    sourceField: 'Items',
    goType: '[]Entry',
    seed: '[]Entry{Entry{N: 3}, Entry{N: 5}}',
    reads: ['bf_get (bf_get .Items "0") "n"', 'bf_get (bf_get .First "0") "n"', 'bf_get (bf_get .Second "0") "n"'],
    range: [':= .Items}}', ':= .Second}}', 'bf_text .N'],
    child: 'Value: []Entry{Entry{N: 3}, Entry{N: 5}},',
  },
]

for (const { fixture, sourceField, goType, seed, reads, range, child } of cases) {
  test(fixture.id, () => {
    const result = compileJSX(fixture.source, 'test.tsx', { adapter: new GoTemplateAdapter() })
    expect(result.errors).toEqual([])
    const types = result.files.find(file => file.type === 'types')?.content ?? ''
    const template = result.files.find(file => file.type === 'markedTemplate')?.content ?? ''

    for (const field of [sourceField, 'First', 'Second']) {
      expect(types).toContain(`\t${field} ${goType} \`json:"-"\``)
      expect(types).toContain(`\t\t${field}: ${seed},`)
    }
    for (const read of reads) expect(template).toContain(read)
    const [conditionRead] = reads
    const operand = conditionRead.startsWith('.') ? conditionRead : `(${conditionRead})`
    expect(template).toContain(`{{if bf_eq ${operand} 3}}`)
    expect(types).toContain('Next: bf.EvalExpr(')
    expect(types).toContain(child)
    for (const part of range) expect(template).toContain(part)
  })
}

test('settled inferred array carries its source-keyed rows through identity memos', () => {
  const result = compileJSX(`
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
const CFG = { rows: [{ n: 3 }, { n: 4 }] }
export function C() {
  const [rows] = createSignal(CFG.rows)
  const first = createMemo(() => rows())
  const second = createMemo(() => first())
  const next = createMemo(() => second()[0].n + 1)
  return <div>
    <p>{rows()[0].n}</p>
    {second()[0].n === 3 && <i>{second().length}</i>}
    <p>{next()}</p>
    <ul>{rows().map(row => <li key={row.n}>{row.n}</li>)}</ul>
    <ol>{first().map(row => <li key={row.n}>{row.n}</li>)}</ol>
    <ul>{second().map(row => <li key={row.n}>{row.n}</li>)}</ul>
  </div>
}
`, 'test.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const types = result.files.find(file => file.type === 'types')?.content ?? ''
  const template = result.files.find(file => file.type === 'markedTemplate')?.content ?? ''

  for (const field of ['Rows', 'First', 'Second']) {
    expect(types).toContain(`\t${field} interface{} \`json:"-"\``)
    expect(types).toContain(`${field}: []interface{}{map[string]interface{}{"n": 3}, map[string]interface{}{"n": 4}}`)
    expect(template).toContain(`:= .${field}}}`)
  }
  expect(template).toContain('bf_eq (bf_get (bf_get .Second "0") "n") 3')
  expect(template).toContain('bf_length .Second')
  expect(template.match(/data-key="{{bf_text \(bf_get \. "n"\)}}"/g)).toHaveLength(3)
  expect(template.match(/}}\{\{bf_text \(bf_get \. "n"\)}}/g)).toHaveLength(3)
})

test('settled nested struct members keep the representation of their own Go storage', () => {
  const result = compileJSX(`
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
type Meta = { n: number }
type Entry = { meta: { n: number }; rows: Meta[][] }
const CFG = { entry: { meta: { n: 3 }, rows: [[{ n: 4 }], [{ n: 5 }]] } }
export function C() {
  const [entry] = createSignal<Entry>(CFG.entry)
  const meta = createMemo(() => entry().meta)
  const first = createMemo(() => meta())
  const rows = createMemo<Meta[][]>(() => entry().rows)
  return <div>
    {entry().meta.n === 3 && <p>{first().n}</p>}
    <p>{rows().length}</p>
    <ul>{rows().map((row, i) => <li key={i}>
      {row.length}
      <ul>{row.map(item => <li key={item.n}>{item.n}</li>)}</ul>
    </li>)}</ul>
  </div>
}
`, 'test.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const template = result.files.find(file => file.type === 'markedTemplate')?.content ?? ''
  expect(template).toContain('bf_eq .Entry.Meta.N 3')
  expect(result.files.find(file => file.type === 'types')?.content).toContain('Rows: [][]Meta{')
  expect(template).toContain('bf_length .Rows')
  expect(template).toContain('bf_length .')
  expect(template).toContain('bf_text .N')
})

test('anonymous typed rows use their synthesized fields in destructured keys and text', () => {
  const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const id = 7
  const [items] = createSignal<{ id: number }[]>([{ id: 2 }, { id: 5 }])
  return <ul>{items().map(({ id }) => <li key={id}>{id}</li>)}</ul>
}
`, 'test.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const template = result.files.find(file => file.type === 'markedTemplate')?.content ?? ''

  expect(template).toContain('data-key="{{bf_text $__bf_item0.ID}}"')
  expect(template).toContain('{{bf_text $__bf_item0.ID}}{{bfTextEnd}}')
})

test('settled destructure steps use the same safe index reads as row members', () => {
  const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { entry: { rows: [{ arr: [] }, { arr: [3] }] } }
export function C() {
  const [entry] = createSignal(CFG.entry)
  return <div>
    <ul>{entry().rows.map(({ arr: [n] }, i) => <li key={i}>{n}</li>)}</ul>
    <ol>{entry().rows.map(({ arr: [, second] }, i) => <li key={i}>{second}</li>)}</ol>
    <ul>{entry().rows.map((r, i) => <li key={i}>{r.arr[0]}</li>)}</ul>
  </div>
}
`, 'test.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const template = result.files.find(file => file.type === 'markedTemplate')?.content ?? ''

  expect(template).toContain('bf_text (bf_get (bf_get $__bf_item0 "arr") "0")')
  expect(template).toContain('bf_text (bf_get (bf_get $__bf_item0 "arr") "1")')
  expect(template).toContain('bf_text (bf_get (bf_get . "arr") "0")')
})

test('settled booleans are empty text through direct, row, destructured and nested reads', () => {
  const result = compileJSX(`
'use client'
import { createSignal } from '@barefootjs/client'
const CFG = { rows: [
  { ok: true, flags: [false], nested: [{ ok: false }] },
  { ok: false, flags: [true], nested: [{ ok: true }] }
] }
export function C() {
  const [rows] = createSignal(CFG.rows)
  return <div>
    <p>{rows()[0].ok}</p>
    <ul>{rows().map((r, i) => <li key={i}>
      {r.ok}:{r.ok ? 'y' : 'n'}:{String(r.ok)}:{r.flags[0]}:{r.flags[i]}
      <ul>{r.nested.map((r, j) => <li key={j}>{r.ok}</li>)}</ul>
    </li>)}</ul>
    <ol>{rows().map(({ ok }, i) => <li key={i}>{ok}</li>)}</ol>
  </div>
}
`, 'test.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const template = result.files.find(file => file.type === 'markedTemplate')?.content ?? ''

  expect(template.match(/\{\{bfTextStart "s\d+"\}\}\{\{bfTextEnd\}\}/g)).toHaveLength(5)
  expect(template).toContain('bf_to_string (bf_get . "ok")')
  expect(template).toContain('bf_truthy (bf_get . "ok")')
  expect(template).toContain('bf_display (bf_text (bf_get (bf_get . "flags") $i))')
})
