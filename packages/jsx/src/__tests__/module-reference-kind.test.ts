import { expect, test } from 'bun:test'
import { ErbAdapter } from '../../../adapter-erb/src/adapter'
import { compileJSX } from '../compiler'
import { checkTemplate, evaluateModule, loadAndRenderReference, templateOracles, textValue } from './module-reference-oracle'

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

function staticExample(module: string, afterComponent = '') {
  return {
    module: `${module}\n${afterComponent}`,
    read: '"Hello"',
    source: `${module}\nexport function Example() { return <p>Hello</p> }\n${afterComponent}`,
    expected: 'fold' as const,
    staticText: 'Hello',
  }
}

const destructuredRows = 'const { rows } = { rows: [] as number[] }; rows.push(1)'
const classEntries = 'class Registry { static entries: string[] = [] }; Registry.entries.push("x")'

const captures = {
  'unobserved object destructuring write': staticExample(destructuredRows),
  'unobserved class static write': staticExample(classEntries),
  'unobserved array destructuring write': staticExample('const [rows] = [[] as number[]]; rows.push(1)'),
  'destructured receiver and function dependency': staticExample(
    'const seed = 2; function value() { return seed }; const { rows } = { rows: [] as number[] }; rows.push(value())'
  ),
  'class method and transitive dependencies': staticExample(
    'const seed = 2; function value() { return seed }; class Data { static value = value() }; class Registry { static entries: number[] = [] }; Registry.entries.push(Data.value)'
  ),
  'class static write through an inherited declaration': staticExample(
    'class Storage { static entries: number[] = [] }; class Registry extends Storage {}; Registry.entries.push(1)'
  ),
  'alias write without markup read': staticExample('const CFG = { n: 1 }; const alias = CFG; alias.n = 2'),
  'declaration after component': staticExample('function append() { return make() };', 'const { rows } = make(); rows.push(append()); function make() { return { rows: [] as unknown[] } }'),
  'var with a write': staticExample('var { rows } = { rows: [] as number[] }; rows.push(1)'),
  'var in a preceding block': staticExample('if (true) { var { rows } = { rows: [] as number[] } }; rows.push(1)'),
  'write in if block': staticExample('const { rows } = { rows: [] as number[] }; if (true) { rows.push(1) }'),
  'write in for block': staticExample('const { rows } = { rows: [] as number[] }; for (let i = 0; i < 2; i++) rows.push(i)'),
  'write in try block': staticExample('const { rows } = { rows: [] as number[] }; try { rows.push(1) } finally {}'),
  'write in labeled block': staticExample('const { rows } = { rows: [] as number[] }; setup: { rows.push(1); break setup }'),
  'write in IIFE': staticExample('const { rows } = { rows: [] as number[] }; (() => rows.push(1))()'),
  'write through an alias chain': staticExample('const a = {}; const b = a; b.x = 1'),
  'write through exported destructure': staticExample('export const { rows } = { rows: [] as number[] }; rows.push(1)'),
  'write through imported binding': staticExample('import { rows } from "data:text/javascript,export%20const%20rows%20%3D%20%5B%5D"; rows.push(1)'),
  'write in static block with external dependency': staticExample(
    'const { rows } = { rows: [] as number[] }; export class Registry { static { rows.push(1) } }'
  ),
  'write through a static getter': staticExample(
    'const { rows } = { rows: [] as number[] }; class Registry { static get entries() { return rows } }; Registry.entries.push(1)'
  ),
  'write initializer depends on destructured declarations': staticExample(
    'const { seed } = { seed: 2 }; const CFG = { n: 0 }; const wrote = (CFG.n += seed)'
  ),
  'write with a shadowed dependency': staticExample(
    'const { rows } = { rows: [] as number[] }; const { missing } = { missing: 9 }; (() => { const missing = 1; rows.push(missing) })()'
  ),
}

const mapKeys = 'const map = new Map([[CFG.a, 0]]);'
const mapValues = 'const map = new Map([[0, CFG.a]]);'
const setValues = 'const set = new Set([CFG.a]);'

const collections = {
  'Map key via keys': example(`${mapKeys} for (const key of map.keys()) key.n = 2`, 'refuse'),
  'Map key via entries': example(`${mapKeys} for (const [key] of map.entries()) key.n = 2`, 'refuse'),
  'Map value via values': example(`${mapValues} for (const value of map.values()) value.n = 2`, 'refuse'),
  'Map key via forEach': example(`${mapKeys} map.forEach((v, k) => { k.n = 2 })`, 'refuse'),
  'Map value via forEach': example(`${mapValues} map.forEach(v => { v.n = 2 })`, 'refuse'),
  'Map key via direct iteration': example(`${mapKeys} for (const [key] of map) key.n = 2`, 'refuse'),
  'Map value via spread': example(`${mapValues} const [[, value]] = [...map]; value.n = 2`, 'refuse'),
  'Map key via Array.from': example(`${mapKeys} const [[key]] = Array.from(map); key.n = 2`, 'refuse'),
  'Map key from iterable constructor': example(`${mapKeys} const copy = new Map(map); for (const key of copy.keys()) key.n = 2`, 'refuse'),
  'Map key stored with set': example('const map = new Map(); map.set(CFG.a, 0); for (const key of map.keys()) key.n = 2', 'refuse'),
  'Set value via spread': example(`${setValues} const [value] = [...set]; value.n = 2`, 'refuse'),
  'Set value via entries': example(`${setValues} for (const [, value] of set.entries()) value.n = 2`, 'refuse'),
  'Set value via forEach second parameter': example(`${setValues} set.forEach((v, k) => { k.n = 2 })`, 'refuse'),
  'Set values from Object.values': example('const set = new Set(Object.values(CFG)); for (const v of set) v.n = 2', 'refuse'),
  'WeakMap value via get': example('const key = {}; const map = new WeakMap([[key, CFG.a]]); map.get(key)!.n = 2', 'refuse'),
  'WeakMap stores then reads a value': example('const key = {}; const map = new WeakMap(); map.set(key, CFG.a); map.get(key)!.n = 2', 'refuse'),
  'collection size and membership': example(`${mapKeys} f(map.size); map.has(CFG.a); ${setValues} f(set.size); set.has(CFG.a)`, 'fold'),
  'collection removal': example(`${mapKeys} map.delete(CFG.a); map.clear(); ${setValues} set.delete(CFG.a); set.clear()`, 'fold'),
  'collections only store references': example('const map = new Map(); map.set(CFG.a, CFG.b); const set = new Set(); set.add(CFG.a)', 'fold'),
  'WeakMap and WeakSet only store references': example(
    'const map = new WeakMap([[CFG.a, CFG.b]]); map.has(CFG.a); map.delete(CFG.a); const set = new WeakSet([CFG.a]); set.add(CFG.b); set.has(CFG.b)',
    'fold'
  ),
  'read through a collection stored in an object': example(
    'const dest = { map: new Map([[CFG.a, 0]]) }; for (const key of dest.map.keys()) key.n = 2', 'refuse'
  ),
}

const loop = (setup: string) => example(setup, 'refuse', 'const CFG = { n: 0 };', 'CFG.n')

const loopHeaders = {
  'for-of var array pattern': loop('for (var [value] of [[1], [2]]) { CFG.n = value }'),
  'for-of var object pattern': loop('for (var { value } of [{ value: 1 }, { value: 2 }]) { CFG.n = value }'),
  'for-in var array pattern': loop('for (var [first] in { ab: 1 }) { CFG.n = first === "a" ? 2 : 1 }'),
  'for-in var object pattern': loop('for (var { length } in { ab: 1 }) { CFG.n = length }'),
  'for await var pattern': loop('for await (var [value] of [[1], [2]]) { CFG.n = value }'),
  'for-of var pattern read after the loop': loop('for (var [value] of [[1], [2]]) {}\nCFG.n = value'),
  'for-of var pattern default writes': loop('for (var [value = CFG.n++] of [[]]) {}'),
  'catch pattern default writes': loop('try { throw [] } catch ([value = CFG.n++]) {}'),
  'classic var read after the loop': loop('for (var i = 0; i < 2; i++) { CFG.n = i + 1 }\nCFG.n = i'),
  'classic var pattern read after the loop': loop('for (var [i] = [0]; i < 2; i++) { CFG.n = i + 1 }\nCFG.n = i'),
  'classic header write runs once': loop('for (var i = CFG.n++; i < 2; i++) { CFG.n += 10 }'),
  'classic header with two declarations': loop('for (var i = 0, [v] = [5]; i < 2; i++) { v++; CFG.n = v }\nCFG.n += v'),
  'for-of var identifier': loop('for (var value of [1, 2]) { CFG.n = value }'),
  'for-of const pattern': loop('for (const [value] of [[1], [2]]) { CFG.n = value }'),
}

test('a later for-of reusing a var does not pull in an earlier loop with no write', async () => {
  const { source } = loop('for (var v of [1]) { document.title = "x" }\nfor (var v of [2]) { CFG.n = v }')
  expect(await loadAndRenderReference(source)).toBe('2')
})

for (const setup of [destructuredRows, classEntries]) {
  test(`Hono loads a static component with ${setup}`, async () => {
    expect(await loadAndRenderReference(staticExample(setup).source)).toBe('Hello')
  })
}

const oracleCases = {
  ...cases,
  ...stores,
  ...captures,
  ...collections,
  ...loopHeaders,
  // The module escape is under test here, so read the folded member on its own.
  'non-literal initializer escape': example('f(TODAY)', 'fold', `${cfg} const TODAY = new Date();`),
}

for (const [name, row] of Object.entries(oracleCases)) {
  const { source, expected, module, read } = row
  const staticText = 'staticText' in row ? row.staticText : undefined
  test(`oracle Hono: ${name}`, async () => {
    expect(await loadAndRenderReference(source)).toBe(textValue(await evaluateModule(module, read)))
  })
  for (const oracle of templateOracles) {
    test(`oracle ${oracle.name}: ${name}`, async () => {
      await checkTemplate(oracle, source, await evaluateModule(module, read), expected === 'fold', staticText)
    }, 30_000)
  }
}
