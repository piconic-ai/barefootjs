/**
 * `prop={row.x || undefined}` on a child inside a loop row. The constructor
 * builds each row's child from a row accessor, so the fallback must not stop
 * it from reading the source rows.
 */
import { describe, test, expect } from 'bun:test'
import { compileFixtureJSX, registerFixtureSiblingShapes } from '@barefootjs/adapter-tests/harness-program'
import { GoTemplateAdapter } from '../adapter/index.ts'

function generate(body: string, fieldParams = '{ v, id }') {
  const adapter = new GoTemplateAdapter()
  registerFixtureSiblingShapes(
    adapter,
    {
      './field.tsx': `export function Field(${fieldParams}: { v?: boolean; id?: string }) { return <input id={id} data-v={v} /> }`,
    },
    { siblingTemplatesRegistered: true },
  )
  const result = compileFixtureJSX(
    `
    import { Field } from './field'
    export function Form(props: { rows: { id: string; b?: boolean }[] }) {
      return <ul>${body}</ul>
    }
    `,
    'form.tsx',
    { adapter, siblingTemplatesRegistered: true },
  )
  expect(result.errors.filter(e => e.severity === 'error')).toEqual([])
  return {
    types: result.files.find(f => f.type === 'types')!.content,
    template: result.files.find(f => f.type === 'markedTemplate')!.content,
  }
}

describe('`row.x || undefined` on a child prop in a loop row', () => {
  test('the row child is keyed and built from the source rows', () => {
    const { types } = generate('{props.rows.map(r => <Field key={r.id} v={r.b || undefined} />)}')
    expect(types).toContain('for i, item := range in.Rows')
    expect(types).toContain('V: bf.Coerce(FieldInput{}.V, bf.JSValue(item.B))')
    expect(types).not.toContain('[]FieldInput')
  })

  test('a sibling row prop does not move the rows to a caller-supplied field', () => {
    const { types } = generate('{props.rows.map(r => <Field key={r.id} id={r.id} v={r.b || undefined} />)}')
    expect(types).toContain('for i, item := range in.Rows')
    expect(types).not.toContain('[]FieldInput')
  })

  test('a wrapped row child with its own default is passed the operand', () => {
    const { template } = generate(
      '{props.rows.map(r => <li key={r.id}><Field v={r.b || undefined} /></li>)}',
      '{ v = false, id }',
    )
    expect(template).not.toContain('bf_keep_truthy')
  })

  test('a wrapped row child without a default keeps the fallback', () => {
    const { template } = generate('{props.rows.map(r => <li key={r.id}><Field v={r.b || undefined} /></li>)}')
    expect(template).toContain('bf_keep_truthy')
  })
})
