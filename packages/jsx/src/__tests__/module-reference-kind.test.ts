import { expect, test } from 'bun:test'
import { ErbAdapter } from '../../../adapter-erb/src/adapter'
import { compileJSX } from '../compiler'
import { checkTemplate, evaluateModule, renderReference, templateOracles, textValue } from './module-reference-oracle'

const cfg = 'const CFG = { a: { n: 1 }, b: { n: 2 } };'
const scalar = 'const CFG = { n: 1 };'
const items = 'const ITEMS = [{ n: 1 }, { n: 2 }];'
const helpers = 'function f(value: unknown) {}\nfunction bump(value: { n: number }) { value.n++ }'
const values = 'const vs = Object.values(CFG);'
const sort = 'sort((a, b) => b.n - a.n)'

function example(setup: string, expected: 'refuse' | 'fold', declaration = cfg, read = 'CFG.a.n') {
  const module = `${helpers}\n${declaration}\n${setup}`
  return {
    module, read,
    source: `${module}\nexport function Example() { return <p>{${read}}</p> }`,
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

const stores = {
  'populated optional property': example('CFG.a = { n: 1 }; CFG.a.n = 2', 'refuse',
    'const CFG: { a?: { n: number } } = {};', 'CFG.a?.n'),
  'pushed nested array': example('rows.push([1]); rows[0].push(2)', 'refuse',
    'const rows: number[][] = [];', 'rows[0][1]'),
  'assign into existing object': example('const target: Partial<typeof CFG> = {}; Object.assign(target, CFG); target.a!.n = 2', 'refuse'),
  'store in object slot': example('const dest: { k?: typeof CFG.a } = {}; dest.k = CFG.a; dest.k!.n = 2', 'refuse'),
  'store in array slot': example('const dest: (typeof CFG.a)[] = []; dest[0] = CFG.a; dest[0].n = 2', 'refuse'),
  'store with push': example('const dest: (typeof CFG.a)[] = []; dest.push(CFG.a); dest[0].n = 2', 'refuse'),
  'store with unshift': example('const dest: (typeof CFG.a)[] = []; dest.unshift(CFG.a); dest[0].n = 2', 'refuse'),
  'store with splice': example('const dest: (typeof CFG.a)[] = []; dest.splice(0, 0, CFG.a); dest[0].n = 2', 'refuse'),
  'store with fill': example('const dest = [{ n: 0 }]; dest.fill(CFG.a); dest[0].n = 2', 'refuse'),
  'store spread into array': example('const dest: (typeof CFG.a)[] = []; dest.push(...Object.values(CFG)); dest[0].n = 2', 'refuse'),
  'store with concat assignment': example('let dest: (typeof CFG.a)[] = []; dest = dest.concat(CFG.a); dest[0].n = 2', 'refuse'),
  'construct Map with member': example('const map = new Map([["k", CFG.a]]); map.get("k")!.n = 2', 'refuse'),
  'store in Map': example('const map = new Map<string, typeof CFG.a>(); map.set("k", CFG.a); map.get("k")!.n = 2', 'refuse'),
  'store in Set': example('const set = new Set<typeof CFG.a>(); set.add(CFG.a); for (const item of set) item.n = 2', 'refuse'),
  'default in binding pattern': example('const { x = CFG.a } = {} as { x?: typeof CFG.a }; x.n = 2', 'refuse'),
  'default in assignment pattern': example('let x: typeof CFG.a; [x = CFG.a] = []; x.n = 2', 'refuse'),
  'computed property in binding pattern': example('const key = "a"; const { [key]: item } = CFG; item.n = 2', 'refuse'),
  'exported class static field': example('export class Init { static updated = ++CFG.n }', 'refuse', scalar, 'CFG.n'),
  'class static block': example('class Init { static { CFG.a.n++ } }', 'refuse'),
  'getter and setter': example('CFG.value = 2', 'refuse',
    'const CFG = { a: { n: 1 }, get value() { return this.a.n }, set value(n: number) { this.a.n = n } };', 'CFG.value'),
  'getter returns shared member': example('const obj = { get value() { return CFG.a } }; obj.value.n = 2', 'refuse'),
  'define property on root': example('Object.defineProperty(CFG.a, "n", { value: 2 })', 'refuse'),
  'define property on destination': example('const obj = {} as typeof CFG; Object.defineProperty(obj, "a", { value: CFG.a }); obj.a.n = 2', 'refuse'),
  'freeze without a write': example('Object.freeze(CFG)', 'fold'),
  'freeze is shallow': example('Object.freeze(CFG).a.n = 2', 'refuse'),
  'spread and replace': example('const dest = { ...CFG }; dest.a = { n: 2 }', 'fold'),
  'clone and write': example('const dest = structuredClone(CFG); dest.a.n = 2', 'fold'),
  'JSON round trip and write': example('const dest = JSON.parse(JSON.stringify(CFG)); dest.a.n = 2', 'fold'),
  'optional method mutation': example('rows.push([1]); rows[0]?.push(2)', 'refuse',
    'const rows: number[][] = [];', 'rows[0][1]'),
  'optional method on populated object': example('CFG.a = [1]; CFG.a?.push(2)', 'refuse',
    'const CFG: { a?: number[] } = {};', 'CFG.a?.[1]'),
  'nested destination through alias': example('const dest = { items: [] as (typeof CFG.a)[] }; const arr = dest.items; arr.push(CFG.a); dest.items[0].n = 2', 'refuse'),
  'store scalar and sort': example('const dest: number[] = []; dest.push(CFG.a.n); dest.sort()', 'fold'),
  'store scalar and pass destination': example('const dest: number[] = []; dest.push(CFG.a.n); f(dest)', 'fold'),
  'store direct root under a slot': example('const dest: { item?: typeof CFG } = {}; dest.item = CFG; dest.item!.a.n = 2', 'refuse'),
  'spread from populated array': example('const dest: (typeof CFG.a)[] = []; dest.push(CFG.a); const copy = [...dest]; copy[0].n = 2', 'refuse'),
  'escape after Object.assign': example('const dest = {} as typeof CFG; Object.assign(dest, CFG); function update(o: typeof CFG) { o.a.n++ } update(dest)', 'refuse'),
  'push member without writing through it': example('const dest: (typeof CFG.a)[] = []; dest.push(CFG.a)', 'fold'),
  'write through at after push': example('rows.push([1]); rows.at(0)?.push(2)', 'refuse',
    'const rows: number[][] = [];', 'rows[0][1]'),
  'using with a writing initializer': example('using resource = { [Symbol.dispose]() {}, value: ++CFG.n };', 'refuse', scalar, 'CFG.n'),
  'mutate through Reflect.set destination': example('const dest = {} as typeof CFG; Reflect.set(dest, "a", CFG.a); dest.a.n = 2', 'refuse'),
}

const oracleCases = {
  ...cases,
  ...stores,
  // The module escape is under test here, so read the folded member on its own.
  'non-literal initializer escape': example('f(TODAY)', 'fold', `${cfg} const TODAY = new Date();`),
}

for (const [name, { source, expected, module, read }] of Object.entries(oracleCases)) {
  test(`oracle Hono: ${name}`, async () => {
    expect(await renderReference(source)).toBe(textValue(await evaluateModule(module, read)))
  })
  for (const oracle of templateOracles) {
    test(`oracle ${oracle.name}: ${name}`, async () => {
      await checkTemplate(oracle, source, await evaluateModule(module, read), expected === 'fold')
    }, 30_000)
  }
}
