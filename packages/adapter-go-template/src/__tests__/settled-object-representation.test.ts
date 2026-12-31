import { expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { fixture as array } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-array'
import { fixture as forward } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-case-keys-forward'
import { fixture as spread } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-case-keys-spread'
import { fixture as inline } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-inline'
import { fixture as named } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-named'
import { fixture as untyped } from '../../../adapter-tests/fixtures/server-value-extra/server-value-extra-static-object-matrix-untyped'
import { GoTemplateAdapter } from '../adapter'

const mapSeed = 'bf.SourceMap{"n": 3, "items": []interface{}{bf.SourceMap{"n": 7}, bf.SourceMap{"n": 8}}}'
const mapReads = ['bf_get_exact .Entry "n"', 'bf_get_exact .First "n"', 'bf_get_exact .Second "n"']
const mapLoop = [':= bf_get_exact .Second "items"}}', 'bf_get_exact . "n"']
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
    goType: 'bf.SourceMap',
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
    child: 'Value: bf.Coerce(ChildInput{}.Value, []Entry{Entry{N: 3}, Entry{N: 5}}),',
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
    expect(types).toContain(`${field}: []interface{}{bf.SourceMap{"n": 3}, bf.SourceMap{"n": 4}}`)
    expect(template).toContain(`:= .${field}}}`)
  }
  expect(template).toContain('bf_eq (bf_get_exact (bf_get .Second "0") "n") 3')
  expect(template).toContain('bf_length .Second')
  expect(template.match(/data-key="{{bf_text \(bf_get_exact \. "n"\)}}"/g)).toHaveLength(3)
  expect(template.match(/}}\{\{bf_text \(bf_get_exact \. "n"\)}}/g)).toHaveLength(3)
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

  expect(template).toContain('bf_text (bf_get (bf_get_exact $__bf_item0 "arr") "0")')
  expect(template).toContain('bf_text (bf_get (bf_get_exact $__bf_item0 "arr") "1")')
  expect(template).toContain('bf_text (bf_get (bf_get_exact . "arr") "0")')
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
  expect(template).toContain('bf_to_string (bf_get_exact . "ok")')
  expect(template).toContain('bf_truthy (bf_get_exact . "ok")')
  expect(template).toContain('bf_display (bf_text (bf_get (bf_get_exact . "flags") $i))')
})

test('settled source keys stay exact in value, condition and destructured row reads', () => {
  const result = compileJSX(`
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
const CFG = { row: { Label: 'present', nested: { ID: 'upper' }, rows: [{ ID: 'upper' }] } }
export function C() {
  const [row] = createSignal<{ Label: string; label?: string; nested: { ID: string; id?: string }; rows: { ID: string; id?: string }[] }>(CFG.row)
  const [key] = createSignal('label')
  const same = createMemo(() => row())
  const rows = createMemo(() => same().rows)
  return <div>
    <p>{row().label ?? 'missing'}:{same().nested?.id ?? 'missing'}:{same().label?.length ?? 0}</p>
    {row().label && <i>unexpected</i>}
    {row()[key()] && <i>unexpected index</i>}
    <p>{row()[key()]}</p>
    <ul>{rows().map(r => <li key={r.id ?? 'missing'}>{r.id ?? 'missing'}</li>)}</ul>
    <ol>{rows().map(({ id }) => <li key={id ?? 'missing'}>{id ?? 'missing'}</li>)}</ol>
  </div>
}
`, 'test.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const template = result.files.find(file => file.type === 'markedTemplate')?.content ?? ''

  expect(template).toContain('bf_keep_nonnil (bf_get_exact .Row "label")')
  expect(template).toContain('bf_get_exact (bf_get_exact .Same "nested") "id"')
  expect(template).toContain('bf_length (bf_get_exact .Same "label")')
  expect(template).toContain('if (bf_truthy (bf_get_exact .Row "label"))')
  expect(template.match(/bf_get_exact \.Row \.Key/g)).toHaveLength(2)
  expect(template).toContain('bf_get_exact . "id"')
  expect(template).toContain('bf_get_exact $__bf_item0 "id"')
})

test('settled object spread passes its source map to the filter evaluator', () => {
  const result = compileJSX(spread.source, 'test.tsx', { adapter: new GoTemplateAdapter() })
  expect(result.errors).toEqual([])
  const types = result.files.find(file => file.type === 'types')?.content ?? ''

  expect(types).toContain('Row: bf.SourceMap{"Label": "upper"}')
  expect(types).toContain('Count: func() int { switch v := bf.EvalExpr(')
  expect(types).toContain('Value: bf.String(bf.EvalExpr(')
  expect(types).toContain(String.raw`\"kind\":\"spread\"`)
})

const collidingStructs = [
  { name: 'ChildValue', source: forward.source, line: 4 },
  {
    name: 'Row',
    source: `type Row = { Label: string; label?: string }
export function C({ rows }: { rows: Row[] }) {
  return <ul>{rows.map(row => <li key={row.Label}>{row.label}</li>)}</ul>
}`,
    line: 1,
  },
  {
    name: 'CRowsItem',
    source: `'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [rows] = createSignal<{ Label: string; label?: string }[]>([{ Label: 'upper' }])
  return <ul>{rows().map(row => <li key={row.Label}>{row.label}</li>)}</ul>
}`,
    line: 4,
  },
  {
    name: 'Row',
    source: `'use client'
import { createMemo } from '@barefootjs/client'
type Row = { Label: string; label?: string }
export function C() {
  const row = createMemo<Row>(() => ({ Label: 'upper' }))
  return <p>{row().label ?? 'missing'}</p>
}`,
    line: 3,
  },
  {
    name: 'CRowsItem',
    source: `'use client'
import { createSignal } from '@barefootjs/client'
export function C() {
  const [rows] = createSignal([{ Label: 'upper', label: 'lower' }])
  return <ul>{rows().map(row => <li key={row.Label}>{row.label}</li>)}</ul>
}`,
    line: 4,
  },
]

for (const { name, source, line } of collidingStructs) {
  test(`refuses colliding properties in ${name} at the declaration`, () => {
    const result = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter() })
    const errors = result.errors.filter(error => error.code === 'BF101' && error.severity === 'error')
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toContain("'Label' and 'label'")
    expect(errors[0].message).toContain('keys differing only in case')
    expect(errors[0].loc.start.line).toBe(line)
    expect(result.files.map(file => file.content).join('\n')).not.toContain(`type ${name} struct`)
  })
}
