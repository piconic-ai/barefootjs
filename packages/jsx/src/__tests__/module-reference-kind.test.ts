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

function compileErb(source: string) {
  return compileJSX(source, 'Example.tsx', { adapter: new ErbAdapter() })
}

function testErbOutcome(rows: Record<string, ReturnType<typeof example>>) {
  for (const [name, { source, expected }] of Object.entries(rows)) {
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
}

testErbOutcome(cases)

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

// A read method's argument is left alone unless the receiver is visibly able to
// run its own method. Each `custom` stand-in writes to what it is given.
const custom = '{ get(v: { n: number }) { v.n = 2 } }'
const pick = 'const cond = false;'
const filled = 'const base = new Map([[CFG.b, 0]]);'
const receiver = (setup: string, expected: 'refuse' | 'fold' = 'refuse') => example(`${pick} ${setup}`, expected)
const customInstance = (declaration: string) => receiver(`${filled} ${declaration}; const recv: any = cond ? base : new Custom(); recv.get(CFG.a)`)

const receivers = {
  'tracker repro, empty Map branch': receiver(`const recv: any = cond ? new Map() : ${custom}; recv.get(CFG.a)`),
  'ternary receiver': receiver(`const base = new Map(); const recv: any = cond ? base : ${custom}; recv.get(CFG.a)`),
  'ternary receiver over a filled Map': receiver(`const recv: any = cond ? new Map([[CFG.b, 0]]) : ${custom}; recv.get(CFG.a)`),
  '?? receiver': receiver(`${filled} const none: any = null; const recv: any = none ?? (cond ? base : ${custom}); recv.get(CFG.a)`),
  '|| receiver': receiver(`${filled} const recv: any = (cond && base) || ${custom}; recv.get(CFG.a)`),
  'inline ternary receiver': receiver(`${filled} (cond ? base : ${custom} as any).get(CFG.a)`),
  'custom has': receiver(`const base = new Set(); const recv: any = cond ? base : { has(v: any) { v.n = 2 } }; recv.has(CFG.a)`),
  'custom set': receiver(`const base = new Map(); const recv: any = cond ? base : { set(v: any) { v.n = 2 } }; recv.set(CFG.a)`),
  'custom add': receiver(`const base = new Set(); const recv: any = cond ? base : { add(v: any) { v.n = 2 } }; recv.add(CFG.a)`),
  'custom delete': receiver(`const base = new Set(); const recv: any = cond ? base : { delete(v: any) { v.n = 2 } }; recv.delete(CFG.a)`),
  'custom size getter': receiver(`const base = new Map(); const recv: any = cond ? base : { get size() { return CFG.a } }; recv.size.n = 2`),
  'spread custom object': receiver(`${filled} const other = ${custom}; const recv: any = cond ? base : { ...other }; recv.get(CFG.a)`),
  'class method': customInstance('class Custom { get(v: any) { v.n = 2 } }'),
  'class field': customInstance('class Custom { get = (v: any) => { v.n = 2 } }'),
  'class constructor assignment': customInstance('class Custom { [key: string]: any; constructor() { this.get = (v: any) => { v.n = 2 } } }'),
  'class expression': customInstance('const Custom = class { get(v: any) { v.n = 2 } }'),
  'subclass override': customInstance('class Custom extends Map<unknown, unknown> { get(v: any) { v.n = 2; return 0 } }'),
  'inherited override': customInstance('class Parent extends Map<unknown, unknown> { get(v: any) { v.n = 2; return 0 } }; class Custom extends Parent {}'),
  'shadowed Set receiver': receiver(`${filled} class Set { has(v: any) { v.n = 2 } }; const recv: any = cond ? base : new Set(); recv.has(CFG.a)`),
  'reassigned receiver': receiver(`let recv: any = new Map([[CFG.b, 0]]); recv = ${custom}; recv.get(CFG.a)`),
  'replaced method': receiver('const recv: any = new Map(); recv.get = (v: any) => { v.n = 2 }; recv.get(CFG.a)'),
  'replaced method through an alias': receiver('const recv: any = new Map(); const alias = recv; alias.get = (v: any) => { v.n = 2 }; recv.get(CFG.a)'),
  'replaced method by Object.assign': receiver(`const recv: any = new Map(); Object.assign(recv, ${custom}); recv.get(CFG.a)`),
  'replaced method by defineProperty': receiver('const recv: any = new Map(); Object.defineProperty(recv, "get", { value: (v: any) => { v.n = 2 } }); recv.get(CFG.a)'),
  'replaced method by Reflect.set': receiver('const recv: any = new Map(); Reflect.set(recv, "get", (v: any) => { v.n = 2 }); recv.get(CFG.a)'),

  // Nothing visibly runs its own method, so the argument is left alone.
  'inline collection receiver': receiver('new Set([CFG.b]).has(CFG.a)', 'fold'),
  'const collection receiver': receiver(`${filled} const recv = base; recv.get(CFG.a)`, 'fold'),
  'two built-in branches': receiver(`${filled} const recv = cond ? base : new WeakMap(); recv.get(CFG.a)`, 'fold'),
  'void branch': receiver(`${filled} const recv = cond ? base : void 0; recv?.get(CFG.a)`, 'fold'),
  'function result branch': receiver(`${filled} function make() { return new Map() }; const recv = cond ? base : make(); recv.get(CFG.a)`, 'fold'),
  'unrelated writes on the instance': receiver(`const recv: any = new Map([[CFG.b, 0]]); const key = String("label"); recv[key] = 1; recv.label = 1; Object.assign(recv, { label: 1 }); Object.defineProperty(recv, "other", { value: 1 }); recv.get(CFG.a)`, 'fold'),
  'collection in an object slot': receiver('const box = { m: new Map([[CFG.b, 1]]) }; box.m.get(CFG.a)', 'fold'),
  'destructured collection': receiver('const { m } = { m: new Map([[CFG.b, 1]]) }; m.get(CFG.a)', 'fold'),
  'collection as a callback parameter': receiver('const list = [new Set([CFG.b])]; list.forEach(s => s.has(CFG.a))', 'fold'),
  'collection as a for-of binding': receiver('const list = [new Set([CFG.b])]; for (const s of list) s.has(CFG.a)', 'fold'),
}

testErbOutcome(receivers)

// Each statement calls something only the browser has. Copying it into the
// server module would throw when that module loads.
test.each([
  ['a for-of binding', 'for (const s of sets) if (s.has(CFG.b)) browserOnly.listen()'],
  ['an object slot, beside an enum', 'enum Mode { On }; const box = { s: new Set([CFG.b]) }; if (box.s.has(CFG.b)) browserOnly.listen(Mode.On)'],
  ['an object slot, beside a component-like function', 'function Register() { browserOnly.listen() }; const box = { s: new Set([CFG.b]) }; if (box.s.has(CFG.b)) Register()'],
] as const)('a read through %s stays out of the server module', async (_name, statement) => {
  const { source } = receiver(`declare const browserOnly: any; const sets = [new Set([CFG.b])]; ${statement}`, 'fold')
  expect(await loadAndRenderReference(source)).toBe('1')
  expect(compileErb(source).errors).toEqual([])
})

// The scope walk reads these declarations as the module's `recv`.
test.each([
  ['a namespace member', 'namespace Other { export const recv = { has(v: any) { v.n = 2 } } }'],
  ['a case clause', 'switch (String(1)) { case "1": const recv = { has(v: any) { v.n = 2 } }; break }'],
] as const)('%s of the same name is not a value of the receiver', (_name, other) => {
  const { source } = receiver(`const recv = new Set([CFG.b]); ${other}; recv.has(CFG.a)`, 'fold')
  expect(compileErb(source).errors).toEqual([])
})

// ERB only: the Hono reference does not emit the module class here, with or without this rule.
test('a subclass without the method does not withdraw the exemption', () => {
  const setup = `${filled} class Sub extends Map<unknown, unknown> {}; const recv = cond ? base : new Sub(); recv.get(CFG.a)`
  expect(compileErb(receiver(setup).source).errors).toEqual([])
})

test('an imported value in a branch does not withdraw the exemption', () => {
  const setup = "import { other } from './other'; const base = new Map([[CFG.b, 0]]); const recv = cond ? base : other; recv.get(CFG.a)"
  expect(compileErb(receiver(setup).source).errors).toEqual([])
})

test('a refused receiver read is escaped by /* @client */', () => {
  const { module } = receivers['ternary receiver']
  const source = `'use client'\n${module}\nexport function Example() { return <p>{/* @client */ CFG.a.n}</p> }`
  expect(compileJSX(source, 'Example.tsx', { adapter: new ErbAdapter() }).errors).toEqual([])
})

// The component-body pass walks only the body, but the receiver it has to prove
// is often a module-level collection.
const rowsModule = 'const ROW = { id: 1 }; const ROWS = [ROW, { id: 2 }]; const NONE = new Set();'
const pinned = 'props.pin ? new Set([ROWS[1]]) : NONE'
const bodyReceiver = (receiver: string, module = '') => `'use client'
${rowsModule} ${module}
export function Example(props: { pin?: boolean }) {
  const rows = ROWS.filter(r => r.id > 0)
  const receiver = ${receiver}
  const first = receiver.has(rows[0])
  return <p>{rows.length}</p>
}`
const referenceError = /can be mutated or observed by reference/

test.each([
  ['a module collection in a ?: branch', bodyReceiver(pinned)],
  ['a module collection behind ??', bodyReceiver('(props.pin ? new Set([ROWS[1]]) : undefined) ?? NONE')],
  ['an alias of a module collection', bodyReceiver('props.pin ? new Set([ROWS[1]]) : ALIAS', 'const ALIAS = NONE;')],
  ['a prop behind ??', bodyReceiver('(props as { ids?: Set<unknown> }).ids ?? new Set([ROWS[1]])')],
] as const)('a component body accepts %s', async (_name, source) => {
  expect(await loadAndRenderReference(source)).toBe('2')
  expect(compileErb(source).errors.filter(error => referenceError.test(error.message))).toEqual([])
})

test.each([
  ['a module-level method patch', bodyReceiver(pinned, 'NONE.has = (v: any) => { v.id = 9; return false };')],
  ['a custom object branch', bodyReceiver('props.pin ? new Set([ROWS[1]]) : { has(v: any) { v.id = 9 } }')],
  ['a module-level reassignment', bodyReceiver(
    'props.pin ? new Set([ROWS[1]]) : other',
    'let other: any = new Set(); function swap() { other = { has(v: any) { v.id = 9 } } } swap();',
  )],
] as const)('a component body refuses %s', (_name, source) => {
  expect(compileErb(source).errors.filter(error => referenceError.test(error.message))).not.toEqual([])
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
  ...receivers,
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
