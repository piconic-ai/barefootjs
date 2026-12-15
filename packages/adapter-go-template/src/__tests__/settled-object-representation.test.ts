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
