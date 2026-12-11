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

describe('destructuring in early JSX return branches', () => {
  const declaration = 'const { o: { c } } = props'
  const branch = `{ ${declaration}; return <b>{c}</b> }`
  function analyze(statements: string) {
    return analyzeComponent(`
      const conf = { o: { c: 1 } }
      export function Note(props: { ok: boolean; o: { c: number } }) {
        ${statements}
        return <i>no</i>
      }
    `, 'test.tsx').errors
  }

  for (const [position, statements] of [
    ['then', `if (props.ok) ${branch}`],
    ['nested if', `if (props.ok) { if (props.o.c) ${branch} }`],
    ['else', `if (props.ok) return <i/>; else ${branch}`],
    ['else if', `if (props.ok) return <i/>; else if (props.o.c) ${branch}`],
  ]) {
    test(`refuses nested props in the ${position} branch`, () => {
      const errors = analyze(statements)
      expect(errors).toHaveLength(1)
      expect(errors[0]).toMatchObject({ code: 'BF101', severity: 'error' })
      expect(errors[0].message).toContain('{ o: { c } } = props')
    })
  }

  test('accepts a single-level props binding', () => {
    expect(analyze('if (props.ok) { const { o } = props; return <b>{o.c}</b> }')).toEqual([])
  })

  test('accepts a nested module constant binding', () => {
    expect(analyze('if (props.ok) { const { o: { c } } = conf; return <b>{c}</b> }')).toEqual([])
  })
})
