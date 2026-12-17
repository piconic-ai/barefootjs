import { describe, expect, test } from 'bun:test'
import { ErbAdapter } from '../../../adapter-erb/src/adapter'
import { HonoAdapter } from '../../../adapter-hono/src/adapter'
import { renderHonoComponent } from '../../../adapter-hono/src/test-render'
import { compileJSX } from '../compiler'

const scalar = 'const CFG = { n: 1 }'
const nested = 'const CFG = { a: { n: 1 } }'
const items = 'const ITEMS = [1, 2]'
const helper = 'function f(value: unknown) { return String(value) }'

function component(setup: string, read: string): string {
  return `${helper}\n${setup}\nexport function Example() { return <p>{${read}}</p> }`
}

function compileErb(source: string) {
  const result = compileJSX(source, 'Example.tsx', { adapter: new ErbAdapter() })
  return {
    template: result.files.find(file => file.type === 'markedTemplate')?.content,
    errors: result.errors.filter(error => error.severity === 'error' || error.code === 'BF101'),
  }
}

describe('module scalar reads through template compilation', () => {
  test.each([
    [scalar, 'const label = String(CFG.n)', 'CFG.n'],
    [scalar, 'const label = Number(CFG.n)', 'CFG.n'],
    [scalar, 'function toDateKey(n: number) { return String(n) }; const key = toDateKey(CFG.n)', 'CFG.n'],
    [scalar, 'const label = `n=${CFG.n}`', 'CFG.n'],
    [scalar, 'const equal = CFG.n === 1', 'CFG.n'],
    [scalar, 'const n = CFG.n; f(n)', 'CFG.n'],
    [scalar, 'f([CFG.n])', 'CFG.n'],
    [scalar, 'for (const k of Object.keys(CFG)) { f(k) }', 'CFG.n'],
    [scalar, 'const values = Object.values(CFG); f(values)', 'CFG.n'],
    [scalar, 'const entries = Object.entries(CFG); f(entries)', 'CFG.n'],
    [items, 'f(ITEMS[0])', 'ITEMS[0]'],
    [items, 'const [a] = ITEMS; f(a)', 'ITEMS[0]'],
    [nested, 'f(CFG.a.n)', 'CFG.a.n'],
    ['const CFG = { n: 1, b: true, nil: null, u: undefined, s: "str" }',
      'f(CFG.b); f(CFG.nil); f(CFG.u); f(CFG.s)', 'CFG.n'],
    ['const CFG = { n: 1, neg: -1 }', 'f(CFG.neg)', 'CFG.n'],
  ] as const)('%s with %s emits 1', (declaration, use, read) => {
    const { template, errors } = compileErb(component(`${declaration};\n${use}`, read))
    expect(errors).toEqual([])
    expect(template).toContain('><%= bf.h(1) %></p>')
  })
})

describe('module writes through template compilation', () => {
  test.each([
    [scalar, 'f(CFG)', 'CFG.n', 1],
    [nested, 'f(CFG.a)', 'CFG.a.n', 1],
    [nested, 'f({...CFG})', 'CFG.a.n', 1],
    [nested, 'f(Object.assign({}, CFG))', 'CFG.a.n', 1],
    [nested, 'const k = String("a"); f(CFG[k])', 'CFG.a.n', 1],
    [nested, 'const alias = CFG.a; f(alias)', 'CFG.a.n', 1],
    [items, 'f(ITEMS)', 'ITEMS[0]', 1],
    ['let CFG = { n: 1 }', '[CFG.n] = [2]', 'CFG.n', 2],
    [scalar, '(CFG.n) = 2', 'CFG.n', 2],
    [scalar, '[(CFG.n)] = [2]', 'CFG.n', 2],
    [scalar, 'const o = { x: 2 }; ({ x: CFG.n } = o)', 'CFG.n', 2],
    [nested, '[CFG.a.n] = [2]', 'CFG.a.n', 2],
    [scalar, 'let rest: number[]; ([[CFG.n = 1], ...rest] = [[2], 3])', 'CFG.n', 2],
    [scalar, 'for (CFG.n of [2]) {}', 'CFG.n', 2],
    [scalar, 'for (CFG.n in { 2: true }) {}', 'CFG.n', 2],
    [nested, 'const alias = Object.values(CFG)[0]; alias.n = 2', 'CFG.a.n', 2],
    [nested, 'const [first] = Object.values(CFG); first.n = 2', 'CFG.a.n', 2],
    [nested, 'Object.entries(CFG).forEach(([, v]) => { v.n = 2 })', 'CFG.a.n', 2],
    [nested, 'const copy = { ...CFG }; copy.a.n = 2', 'CFG.a.n', 2],
  ] as const)('%s with %s refuses in ERB and renders in Hono', async (declaration, write, read, value) => {
    const source = component(`${declaration};\n${write}`, read)
    const template = await renderHonoComponent({ source, adapter: new HonoAdapter() })
    expect(template).toMatch(new RegExp(`<p[^>]*>${value}</p>`))
    const erb = compileErb(source)
    expect(erb.errors).toMatchObject([{
      code: 'BF101',
      severity: 'error',
      loc: { start: { line: 4 } },
    }])
    expect(erb.template || '').toBe('')
  })
})
