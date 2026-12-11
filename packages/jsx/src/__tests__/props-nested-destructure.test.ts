import { describe, expect, test } from 'bun:test'
import { analyzeComponent } from '../analyzer'

for (const position of ['parameter', 'body'] as const) {
  describe(`nested props in the component ${position}`, () => {
    for (const [shape, leaf, label] of [
      ['o: { x = 1 } = {}', 'x', 'object and leaf defaults'],
      ['o: { c }', 'c', 'plain leaf'],
      ['o: { p: { y } }', 'y', 'two levels'],
      ['o: { c: d }', 'd', 'renamed leaf'],
      ['o: [a]', 'a', 'array binding'],
      ['o: { ...rest }', 'rest', 'nested rest'],
      ['o: { [key]: x }', 'x', 'computed key'],
      ['o: { c }', 'c', 'leaf shadowing a module constant'],
    ]) {
      test(`refuses ${label} before emitting a leaf read`, () => {
        const pattern = `{ ${shape} }`
        const param = position === 'parameter' ? pattern : 'props'
        const declaration = position === 'body' ? `const ${pattern} = props` : ''
        const moduleDecl = label === 'leaf shadowing a module constant' ? 'const c = 1' : ''
        const source = `${moduleDecl}
          export function Note(${param}: { o?: any }) {
            ${declaration}
            return <b>{${leaf}}</b>
          }`
        const { errors } = analyzeComponent(source, 'test.tsx')
        expect(errors).toHaveLength(1)
        expect(errors[0]).toMatchObject({ code: 'BF101', severity: 'error' })
        expect(errors[0].message).toContain(position === 'body' ? `${pattern} = props` : pattern)
      })
    }
  })
}
