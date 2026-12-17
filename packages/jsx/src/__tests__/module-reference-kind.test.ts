import { expect, test } from 'bun:test'
import { ErbAdapter } from '../../../adapter-erb/src/adapter'
import { compileJSX } from '../compiler'

const cfg = 'const CFG = { a: { n: 1 }, b: { n: 2 } };'
const scalar = 'const CFG = { n: 1 };'
const items = 'const ITEMS = [{ n: 1 }, { n: 2 }];'
const helpers = 'function f(value: unknown) {}\nfunction bump(value: { n: number }) { value.n++ }'
const values = 'const vs = Object.values(CFG);'
const sort = 'sort((a, b) => b.n - a.n)'

function example(setup: string, expected: 'refuse' | 'fold', declaration = cfg, read = 'CFG.a.n') {
  return {
    source: `${helpers}\n${declaration}\n${setup}\nexport function Example() { return <p>{${read}}</p> }`,
    expected,
  }
}

const cases = {
  delete: example('delete CFG.a.n', 'refuse'),
  'alias write': example('const alias = CFG; alias.a.n = 2', 'refuse'),
  'destructured alias write': example('const { a } = CFG; a.n = 2', 'refuse'),
  'Object.assign': example('Object.assign(CFG, { a: { n: 2 } })', 'refuse'),
  'root array push': example('ITEMS.push({ n: 3 })', 'refuse', items, 'ITEMS[0].n'),
  'bare escape': example('f(CFG)', 'refuse'),
  'member escape': example('f(CFG.a)', 'refuse'),
  'object spread escape': example('f({ ...CFG })', 'refuse'),
  'array spread escape': example('f([...ITEMS])', 'refuse', items, 'ITEMS[0].n'),
  'scalar argument': example('String(CFG.n)', 'fold', scalar, 'CFG.n'),
  'const scalar alias': example('const n = CFG.n; f(n)', 'fold', scalar, 'CFG.n'),
  'boxed scalar': example('f([CFG.n])', 'fold', scalar, 'CFG.n'),
  'Object.keys': example('f(Object.keys(CFG))', 'fold'),
  'all-scalar Object.values': example('f(Object.values(CFG))', 'fold', scalar, 'CFG.n'),
  'scalar array assignment': example('[CFG.n] = [2]', 'refuse', scalar, 'CFG.n'),
  'scalar object assignment': example('const o = { x: 2 }; ({ x: CFG.n } = o)', 'refuse', scalar, 'CFG.n'),
  'nested array assignment': example('[CFG.a.n] = [2]', 'refuse'),
  'indexed values alias write': example('const alias = Object.values(CFG)[0]; alias.n = 2', 'refuse'),
  'destructured values alias write': example('const [first] = Object.values(CFG); first.n = 2', 'refuse'),
  'destructured entries callback write': example('const entries = Object.entries(CFG); entries.forEach(([, v]) => { v.n = 2 })', 'refuse'),
  'sort values directly': example(`Object.values(CFG).${sort}`, 'fold'),
  'sort values alias': example(`${values} vs.${sort}`, 'fold'),
  'reverse values alias': example(`${values} vs.reverse()`, 'fold'),
  'push to values alias': example(`${values} vs.push({ n: 3 })`, 'fold'),
  'replace slot in values alias': example(`${values} vs[0] = { n: 3 }`, 'fold'),
  'truncate values alias': example(`${values} vs.length = 0`, 'fold'),
  'write through values alias': example(`${values} vs[0].n = 2`, 'refuse'),
  'write through values callback': example(`${values} vs.forEach(v => { v.n = 2 })`, 'refuse'),
  'write through values directly': example('Object.values(CFG)[0].n = 2', 'refuse'),
  'delete through values alias': example(`${values} delete vs[0].n`, 'refuse'),
  'write through for-of alias': example(`${values} for (const v of vs) { v.n = 2 }`, 'refuse'),
  'write through reduce element': example(`${values} vs.reduce((acc, v) => { v.n = 2; return acc }, 0)`, 'refuse'),
  'write through find result': example(`${values} vs.find(v => v.n === 1)!.n = 2`, 'refuse'),
  'reassigned let alias': example('let alias = { value: 0 }; alias = CFG.a; bump(alias.value)', 'refuse',
    'const CFG = { a: { value: { n: 1 } } };', 'CFG.a.value.n'),
  'unchanged let scalar alias': example('let alias = CFG.n; f(alias)', 'fold', scalar, 'CFG.n'),
  'sort a slice': example('ITEMS.slice().sort()', 'fold', items, 'ITEMS[0].n'),
  'sort the root': example('ITEMS.sort()', 'refuse', items, 'ITEMS[0].n'),
  'pure map': example('ITEMS.map(x => x.n)', 'fold', items, 'ITEMS[0].n'),
  'sort mapped members': example('ITEMS.map(x => x).sort()', 'fold', items, 'ITEMS[0].n'),
  'write through mapped members': example('ITEMS.map(x => x)[0].n = 2', 'refuse', items, 'ITEMS[0].n'),
  'write through filtered members': example('ITEMS.filter(x => x.n)[0].n = 2', 'refuse', items, 'ITEMS[0].n'),
  'replace a copied object slot': example('const copy = Object.assign({}, CFG); copy.a = { n: 3 }', 'fold'),
  'write through copied object slot': example('const copy = { ...CFG }; copy.a.n = 2', 'refuse'),
  'write through unknown key': example('const key = String("a"); CFG[key].n = 2', 'refuse'),
  'non-literal initializer escape': example('f(TODAY)', 'fold', `${cfg} const TODAY = new Date();`, 'CFG.a.n + (TODAY ? 0 : 0)'),
}

for (const [name, { source, expected }] of Object.entries(cases)) {
  test(name, () => {
    const result = compileJSX(source, 'Example.tsx', { adapter: new ErbAdapter() })
    const errors = result.errors.filter(error => error.code === 'BF101' || error.severity === 'error')
    const template = result.files.find(file => file.type === 'markedTemplate')?.content
    if (expected === 'refuse') {
      expect(errors).toMatchObject([{ code: 'BF101', severity: 'error' }])
      expect(template || '').toBe('')
    } else {
      expect(errors).toEqual([])
      expect(template).toMatch(/bf\.h\(\(?1(?:\)|\s*\+)/)
    }
  })
}
