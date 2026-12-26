/**
 * Which object-iteration loops over a component keep a rows field. The
 * constructor can build rows from an array's elements, not from a map's keys.
 * What the rows render is the `object-iteration-component-rows` fixture.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter'

function template(type: string, call: string) {
  const source = `import { Row } from './row'
export function Rows({ data }: { data: ${type} }) {
  return <ul>{${call}(data).map(v => <Row key={v} label={v} />)}</ul>
}`
  const result = compileJSX(source, 'Rows.tsx', { adapter: new GoTemplateAdapter() })
  return result.files.find(f => f.path.endsWith('.tmpl'))?.content
}

describe('object iteration over component rows', () => {
  test.each([
    ['Record<string, string>', 'Object.keys'],
    ['Record<string, string>', 'Object.values'],
  ])('%s: %s ranges over the map', (type, call) => {
    expect(template(type, call)).toContain('range $')
    expect(template(type, call)).not.toContain('.Rows')
  })

  test('Object.values of an array prop keeps the rows field', () => {
    expect(template('string[]', 'Object.values')).toContain('.Rows')
  })
})
