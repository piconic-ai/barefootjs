// A template reads a computed const as its initializer (#3494): the shared
// substitution every template adapter applies before lowering an
// expression, against metadata built by the real pipeline.

import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { buildMetadata } from '../compiler'
import { lookupLiteralConst } from '../augment-inherited-props'
import { isSupported, parseExpression, serializeParsedExpr, stringifyParsedExpr } from '../expression-parser'
import { computedConstContext, inlineComputedConsts } from '../adapters/computed-const'

function inliner(source: string, shadowed: readonly string[] = [], adapterBound: readonly string[] = []) {
  const metadata = buildMetadata(analyzeComponent(source, 'test.tsx'))
  const ctx = computedConstContext(metadata, name => shadowed.includes(name), name => adapterBound.includes(name))
  return (expr: string) => stringifyParsedExpr(inlineComputedConsts(parseExpression(expr), ctx))
}

describe('inlineComputedConsts (#3494)', () => {
  test('substitutes a filter count with its callback scope intact', () => {
    const inline = inliner(`
      export function C(props: { xs: { on: boolean }[] }) {
        const row = { on: false }
        const count = props.xs.filter(row => row.on).length
        return <p>{count}{row.on}</p>
      }
    `)
    expect(inline('count')).toBe('props.xs.filter(row => row.on).length')
  })

  for (const method of ['filter', 'find', 'some', 'every', 'findIndex', 'findLast', 'findLastIndex']) {
    test.each(['async row => row.on', 'function* (row) { return row.on }'])(
      `refuses ${method} with %s in a server value`, (callback) => {
        const call = `props.rows.${method}(${callback})`
        expect(isSupported(parseExpression(call))).toMatchObject({ supported: false, reason: expect.stringContaining('synchronous') })
      },
    )
  }

  test.each(['async row => row.on', 'function* (row) { return row.on }'])('does not serialize a filter count using %s', (callback) => {
    expect(serializeParsedExpr(parseExpression(`props.rows.filter(${callback}).length`))).toBeNull()
  })

  test('refuses a component const counting the truthy promises returned by an async filter', () => {
    const inline = inliner(`
      export function C(props: { rows: { on: boolean }[] }) {
        const count = props.rows.filter(async row => row.on).length
        return <p>{count}</p>
      }
    `)
    expect(isSupported(parseExpression(inline('count')))).toMatchObject({
      supported: false,
      reason: expect.stringContaining('synchronous'),
    })
  })

  const source = `
    'use client'
    import { createSignal, useContext, createContext } from '@barefootjs/client'
    const Theme = createContext('light')
    function makeLabel() { const l = 'x'; return l }
    function plainLabel() { return 'x' }
    export function C(props: { v: string; n: number; label?: string; labels: Record<string, string> }) {
      const [count] = createSignal(1)
      const cls = 'btn ' + props.v
      const wide = cls + ' w-full'
      const twice = props.n * 2
      const doubled = count() * 2
      const fallback = props.label ?? 'Default'
      const keys = Object.keys(props.labels)
      const total = 5
      const opaque = makeLabel()
      const plain = plainLabel() + '!'
      const theme = useContext(Theme)
      const format = (s: string) => s.trim()
      return <p class={wide}>{twice}{doubled}{fallback}{keys.length}{total}{opaque}{theme}{format('a')}</p>
    }
  `

  test('a const computed from props reads as its initializer, through a const of a const', () => {
    const inline = inliner(source)
    expect(inline('twice')).toBe('props.n * 2')
    expect(inline('wide')).toBe('"btn " + props.v + " w-full"')
    expect(inline('fallback')).toBe('props.label ?? "Default"')
  })

  test('a const initialized from a function a template inlines reads as what the function returns (#3721)', () => {
    expect(inliner(source)('plain')).toBe('"x" + "!"')
  })

  test('a signal read stays a getter call inside the initializer', () => {
    expect(inliner(source)('doubled')).toBe('count() * 2')
  })

  test('an initializer no template lowers is still substituted, for the adapter to refuse', () => {
    expect(inliner(source)('keys.length')).toBe('Object.keys(props.labels).length')
  })

  test('a literal const, an opaque accessor, a context consumer and a function stay as read', () => {
    const inline = inliner(source)
    for (const name of ['total', 'opaque', 'theme']) expect(inline(name)).toBe(name)
    expect(inline("format('a')")).toBe('format("a")')
  })

  test('a name a loop row binds at the read site is the row, not the const', () => {
    expect(inliner(source, ['twice'])('twice')).toBe('twice')
  })

  test('an initializer whose free name the read site rebinds is left alone', () => {
    expect(inliner(source, ['props'])('twice')).toBe('twice')
  })

  test('a const the adapter binds itself stays as read, also inside another initializer', () => {
    const inline = inliner(source, [], ['cls'])
    expect(inline('cls')).toBe('cls')
    expect(inline('wide')).toBe('cls + " w-full"')
  })

  test('a callback param shadowing the name keeps the param', () => {
    expect(inliner(source)('rows.map(twice => twice + 1)')).toBe('rows.map(twice => twice + 1)')
  })

  test('a props destructure binding stays as read: the adapter binds it as a props param', () => {
    const inline = inliner(`
      function A(props: { value: number; label?: string }) {
        const { value, label: text = 'none' } = props
        const shown = text + '!'
        return <div>{value}{text}{shown}</div>
      }
      export { A }
    `)
    expect(inline('text')).toBe('text')
    expect(inline('value')).toBe('value')
    expect(inline('shown')).toBe('text + "!"')
  })

  test('a const named like a prop with no default of its own still reads as its initializer', () => {
    const inline = inliner(`
      export function B(props: { label?: string }) {
        const label = props.label ?? 'Default'
        return <p>{label}</p>
      }
    `)
    expect(inline('label')).toBe('props.label ?? "Default"')
  })
})

describe('module array consts used as method receivers', () => {
  const source = `
    const QS = ['a', '']
    const EMPTY: string[] = []
    const FLAGS = [true, false]
    const SCALARS = [0, false]
    const VALUES = [0, false, undefined]
    const NESTED = [['a'], ['b']]
    const MIXED = [false, [1]]
    const NEEDLE = 'a'
    const ALIAS = NEEDLE
    const EMPTY_NEEDLE = ''
    const ZERO_NEEDLE = 0
    const FALSE_NEEDLE = false
    const ABSENT_NEEDLE = undefined
    export function C() {
      return <p>{QS.join('-')}{EMPTY.join('-')}{FLAGS.join()}{VALUES.includes(0) ? 'y' : 'n'}</p>
    }
  `

  test.each([
    ["QS.join('-')", '"a-"'],
    ['QS.join(sep)', '["a", ""].join(sep)'],
    ["QS.join('-', extra())", '["a", ""].join("-", extra())'],
    ["EMPTY.join('-')", '""'],
    ['FLAGS.join()', '"true,false"'],
    ['VALUES.includes(false)', '[0, false, undefined].includes(false)'],
    ['VALUES.includes(undefined)', '[0, false, undefined].includes(undefined)'],
    ["QS.includes('z') ? 'y' : 'n'", '["a", ""].includes("z") ? "y" : "n"'],
    ["QS.map(q => q + '!').join('-')", '["a", ""].map(q => q + "!").join("-")'],
    ["QS.slice(1).join('-')", '""'],
    ["QS.slice(start).join('-')", '["a", ""].slice(start).join("-")'],
    ["NESTED.flat().slice(1).join('-')", '"b"'],
    ["NESTED.flat(depth).join('-')", '[["a"], ["b"]].flat(depth).join("-")'],
    ["MIXED.slice(1).join('-') === '1'", '"1" === "1"'],
    ['QS.includes(NEEDLE)', '["a", ""].includes("a")'],
    ['QS.includes(ALIAS)', '["a", ""].includes("a")'],
    ['QS.includes(EMPTY_NEEDLE)', '["a", ""].includes("")'],
    ['SCALARS.includes(ZERO_NEEDLE)', '[0, false].includes(0)'],
    ['SCALARS.includes(FALSE_NEEDLE)', '[0, false].includes(false)'],
    ['QS.includes(ABSENT_NEEDLE)', '["a", ""].includes(undefined)'],
  ])('substitutes the receiver in %s', (expr, expected) => {
    expect(inliner(source)(expr)).toBe(expected)
  })

  test('keeps callback, row and adapter bindings in scope', () => {
    expect(inliner(source)('rows.map(QS => QS.join("-"))')).toBe('rows.map(QS => QS.join("-"))')
    expect(inliner(source, ['QS'])('QS.join("-")')).toBe('QS.join("-")')
    expect(inliner(source, [], ['QS'])('QS.join("-")')).toBe('QS.join("-")')
    expect(inliner(source)('rows.map(NEEDLE => QS.includes(NEEDLE))')).toBe('rows.map(NEEDLE => QS.includes(NEEDLE))')
    expect(inliner(source, ['NEEDLE'])('QS.includes(NEEDLE)')).toBe('QS.includes(NEEDLE)')
    expect(inliner(source, [], ['NEEDLE'])('QS.includes(NEEDLE)')).toBe('QS.includes(NEEDLE)')
  })

  test('preserves array names for the adapter’s own literal member and loop lookups', () => {
    expect(inliner(source)('QS[0]')).toBe('QS[0]')
    expect(inliner(source)('QS')).toBe('QS')
  })
})

describe('a const hop resolved where each const is declared (#3696)', () => {
  const source = `
    'use client'
    import { createSignal } from '@barefootjs/client'
    const x = 'module'
    const a = x
    const base = 'm-base'
    const tag = base + '!'
    const alias = tag
    const k = 'mk'
    const ka = k
    function helper() { return 'h' }
    const viaHelper = helper
    export function C({ rows, base }: { rows: string[]; base: string }) {
      const [k] = createSignal('sig')
      const x = 'local'
      const b = a
      const c = alias
      const d = ka
      const helper = 'local-helper'
      const e = viaHelper
      return <ul>{rows.map((a, x) => <li key={a}>{b}{c}{d}{e}</li>)}</ul>
    }
  `

  test('a module const read under a row that shadows its name reads the module binding', () => {
    const inline = inliner(source, ['a', 'x'])
    expect(inline('b')).toBe('"module"')
  })

  test('a module const initializer reads module consts, not the component prop or const of the same name', () => {
    expect(inliner(source, ['alias', 'tag'])('c')).toBe('"m-base" + "!"')
    expect(inliner(source, ['ka'])('d')).toBe('"mk"')
  })

  test('the same module const read with nothing shadowed still reads the module binding', () => {
    const inline = inliner(source)
    expect(inline('b')).toBe('"module"')
    expect(inline('c')).toBe('"m-base" + "!"')
  })

  test('a component const shadows a module const of the same name', () => {
    expect(inliner(source)('x')).toBe('x')
  })

  test('a module binding with no const to read is left alone when the component rebinds its name', () => {
    expect(inliner(source, ['viaHelper'])('e')).toBe('e')
  })
})

describe('only names the component scope binds shadow a module const (#3696)', () => {
  const source = `
    'use client'
    const label = 'module' + '!'
    const tagged = label + '?'
    const title = 'm-title'
    const viaTitle = title
    const n = 1
    export function C(props: { label: string; title: string; n: number; rows: string[] }) {
      const { title } = props
      const n = props.n * 2
      const shown = label
      const hop = tagged
      const t = viaTitle
      const m = n
      return <ul>{props.rows.map(tagged => <li key={tagged}>{shown}{hop}{t}{m}</li>)}</ul>
    }
  `

  test('a prop reached only through the props object does not shadow a module const', () => {
    const inline = inliner(source)
    expect(inline('shown')).toBe('"module" + "!"')
    expect(inline('label')).toBe('"module" + "!"')
    expect(inliner(source, ['tagged'])('hop')).toBe('"module" + "!" + "?"')
  })

  test('a module const named like a props destructure binding is still the module const', () => {
    expect(inliner(source, ['viaTitle'])('t')).toBe('"m-title"')
  })

  test('a computed component const shadows a literal module const of the same name', () => {
    expect(inliner(source)('m')).toBe('props.n * 2')
  })
})

describe('a read of an object const reads what the object holds (#3844)', () => {
  const source = `
    'use client'
    import { createSignal } from '@barefootjs/client'
    const MODULE = { label: 'mod', inner: { mode: 'dark' } }
    export function C(props: { n: number; kind: 'ok' | 'err'; other?: 'ok' | 'nope'; free: string; proto: 'ok' | 'toString' }) {
      const [sel] = createSignal('ok')
      const flags = { big: props.n > 1, label: 'L' + props.n }
      const labels = { ok: 'Fine', err: 'Broken' }
      const numbered = { 1: 'one', two: 'two' }
      const mutated = { a: 1 }
      mutated.a = 2
      return <p>{flags.label}</p>
    }
  `

  test('a member read is the value the literal gives the key, a missing key undefined', () => {
    const inline = inliner(source)
    expect(inline('flags.big ? "big" : "small"')).toBe('props.n > 1 ? "big" : "small"')
    expect(inline("flags['label']")).toBe('"L" + props.n')
    expect(inline('flags.missing')).toBe('undefined')
    expect(inline('MODULE.inner.mode')).toBe('"dark"')
  })

  test('a read off a projected value keeps it as its object', () => {
    const metadata = buildMetadata(analyzeComponent(source, 'test.tsx'))
    const inlined = inlineComputedConsts(parseExpression('flags.label.length'), computedConstContext(metadata, () => false))
    expect(inlined.kind === 'member' && inlined.property === 'length' && inlined.object.kind).toBe('binary')
  })

  test('an index typed as a union of string literals is the conditional over the keys it can hold', () => {
    const inline = inliner(source)
    expect(inline('labels[props.kind]')).toBe('props.kind === "ok" ? "Fine" : props.kind === "err" ? "Broken" : undefined')
    expect(inline('labels[props.other]')).toBe('props.other === "ok" ? "Fine" : undefined')
    expect(inline('numbered[props.kind]')).toBe('undefined')
  })

  test('an index whose keys are not all known reads the literal, for the adapter to refuse', () => {
    const inline = inliner(source)
    const literal = '({ ok: "Fine", err: "Broken" })'
    expect(inline('labels[props.free]')).toBe(`${literal}[props.free]`)
    expect(inline('labels[props.proto]')).toBe(`${literal}[props.proto]`)
    expect(inline('labels[sel()]')).toBe(`${literal}[sel()]`)
    expect(inline('labels[pick(props.kind)]')).toBe(`${literal}[pick(props.kind)]`)
    expect(inline('rows.map(kind => labels[kind])')).toBe(`rows.map(kind => ${literal}[kind])`)
  })

  test('a whole read or an inherited key leaves the expression as written', () => {
    const inline = inliner(source)
    expect(inline('f(flags)')).toBe('f(flags)')
    expect(inline('flags.label + flags.toString')).toBe('flags.label + flags.toString')
    expect(inline('MODULE.inner')).toBe('MODULE.inner')
  })

  test('a mutated object, a shadowed name and a capturing callback param are left alone', () => {
    expect(inliner(source)('mutated.a')).toBe('mutated.a')
    expect(inliner(source, ['flags'])('flags.label')).toBe('flags.label')
    expect(inliner(source)('rows.map(props => flags.label)')).toBe('rows.map(props => flags.label)')
    expect(inliner(source)('rows.map(flags => flags.label)')).toBe('rows.map(flags => flags.label)')
  })
})

describe('a body destructure of a const object is one const per binding (#3844)', () => {
  const consts = (source: string) =>
    Object.fromEntries(buildMetadata(analyzeComponent(source, 'test.tsx')).localConstants.filter(c => !c.isModule).map(c => [c.name, c.value]))

  test('a local, a module and a rest source; renamed, nested and defaulted bindings', () => {
    expect(consts(`
      const MOD = { a: { b: 1 } }
      export function C({ t, ...rest }: { t: string; tone: string }) {
        const conf = { tone: 'info' }
        const { tone: tn, missing = 'x' } = conf
        const { a: { b } } = MOD
        const { tone } = rest
        return <p>{tn}{missing}{b}{tone}</p>
      }
    `)).toMatchObject({ tn: 'conf.tone', missing: 'conf.missing === undefined ? "x" : conf.missing', b: 'MOD.a.b', tone: 'rest.tone' })
  })

  test('a rest of a props-object body destructure reads the props object, a taken key its default', () => {
    const metadata = buildMetadata(analyzeComponent(`
      export function C(props: { label: string; id?: string }) {
        const { label, ...rest } = props
        const { id, label: gone = 'g' } = rest
        return <p {...rest}>{label}{id}{gone}</p>
      }
    `, 'test.tsx'))
    expect(metadata.restPropsName).toBe('rest')
    expect(metadata.restPropsOmittedKeys).toEqual(['label'])
    expect(metadata.restPropsExpandedKeys).toEqual(['id'])
    const values = Object.fromEntries(metadata.localConstants.map(c => [c.name, c.value]))
    expect(values).toMatchObject({ id: 'props.id', gone: '"g"' })
  })

  test('a source declared later, a let source, a rest element or a computed default is not collected', () => {
    const names = (source: string) => buildMetadata(analyzeComponent(source, 'test.tsx')).localConstants.map(c => c.name)
    expect(names(`export function C() { const { a } = later; const later = { a: 1 }; return <p>{a}</p> }`)).not.toContain('a')
    expect(names(`export function C() { let conf = { a: 1 }; const { a } = conf; return <p>{a}</p> }`)).not.toContain('a')
    expect(names(`export function C() { const conf = { a: 1, b: 2 }; const { a, ...more } = conf; return <p>{a}</p> }`)).not.toContain('a')
    expect(names(`export function C({ d }: { d: number }) { const conf = { a: 1 }; const { a = d } = conf; return <p>{a}</p> }`)).not.toContain('a')
  })
})

describe('module writes before a template read', () => {
  test.each([
    ['text', '<p>{B}</p>', 'const B = n'],
    ['attribute', '<p data-n={B} />', 'const B = n'],
    ['chain', '<p>{B}</p>', 'const A = n; const B = A'],
  ])('inlines a never-written module let in %s position', (_position, markup, aliases) => {
    const metadata = buildMetadata(analyzeComponent(`
      let n = 1
      ${aliases}
      export function C() { return ${markup} }
    `, 'test.tsx'))
    const isShadowed = () => false
    const ctx = computedConstContext(metadata, isShadowed, () => false)
    const name = stringifyParsedExpr(inlineComputedConsts(parseExpression('B'), ctx))
    // The computed inliner leaves literal bindings for the adapter's lookup.
    expect(lookupLiteralConst(name, metadata.localConstants, isShadowed)).toEqual({ kind: 'number', text: '1', value: 1 })
  })

  test('inlines a member of a never-written module let object literal', () => {
    const inline = inliner(`
      let CFG = { n: 1 }
      export function C() { return <p>{CFG.n}</p> }
    `)
    expect(inline('CFG.n')).toBe('1')
  })

  test('leaves a chain of const aliases to a reassigned module let for generic lowering', () => {
    const inline = inliner(`
      let n = 1
      n = 2
      const A = n
      const B = A
      const D = B
      export function C() { return <p>{D}</p> }
    `)
    expect(inline('D')).toBe('A')
  })

  test.each(['CFG.n = 3', 'const write = (CFG.n = 3)'])('leaves a member read after %s for generic lowering', write => {
    const inline = inliner(`
      const CFG = { n: 1 }
      ${write}
      export function C() { return <p>{CFG.n}</p> }
    `)
    expect(inline('CFG.n')).toBe('CFG.n')
  })

  test('keeps a module member readable when the write is deferred to a handler', () => {
    const inline = inliner(`
      'use client'
      const CFG = { n: 1 }
      export function C() {
        return <button onClick={() => { CFG.n = 3 }}>{CFG.n}</button>
      }
    `)
    expect(inline('CFG.n')).toBe('1')
  })
})

test('inlines a component let whose conditional reassignment was folded into its initializer', () => {
  const inline = inliner(`
    export function C(props: { label?: string }) {
      let label = props.label ?? 'Default'
      if (!label) label = 'Fallback'
      return <p>{label}</p>
    }
  `)
  const expected = parseExpression('!(props.label ?? "Default") ? "Fallback" : (props.label ?? "Default")')
  expect(inline('label')).toBe(stringifyParsedExpr(expected))
})

describe('a const running a callback array method (#4159)', () => {
  const source = `
    'use client'
    export function C(props: { rows: string[] }) {
      const joined = props.rows.map(row => row).join('')
      const upper = joined.toUpperCase()
      const list = [props.rows.some(row => row === 'a')]
      const first = props.rows.map(([c]) => c).join('')
      const acts = props.rows.map(row => () => row)
      const wrapped = { first: props.rows.map(([c]) => c).join(''), label: 'l', size: props.rows.length, on: true }
      const form = makeForm({ onSubmit: () => {} })
      return <p>{joined}{upper}{list.length}{first}{acts.length}{wrapped.first}{wrapped.label}{form.title}</p>
    }
  `

  test('reads as its initializer, through a const of a const and an array literal', () => {
    const inline = inliner(source)
    expect(inline('joined')).toBe('props.rows.map(row => row).join("")')
    expect(inline('upper')).toContain('props.rows.map(row => row)')
    expect(inline('list.length')).toContain('props.rows.some')
  })

  test('a value the shared gate cannot lower stays as written, for checkUnreadableReads', () => {
    for (const read of ['first', 'acts', 'wrapped.first']) expect(inliner(source)(read)).toBe(read)
  })

  test('an entry beside an unreadable callback reads as its own value', () => {
    const inline = inliner(source)
    expect(inline('wrapped.label')).toBe('"l"')
    expect(inline('wrapped.on')).toBe('true')
    expect(inline('wrapped.size')).toBe('props.rows.length')
  })

  test('a const holding a handler some other way stays as read', () => {
    expect(inliner(source)('form.title')).toBe('form.title')
  })

  test('a props destructure default holding a callback stays with the adapter', () => {
    const inline = inliner(`
      export function C(props: { b?: string[] }) {
        const { b = ['y', ''].filter(x => x !== '') } = props
        return <p>{b.length}</p>
      }
    `)
    expect(inline('b.length')).toBe('b.length')
  })
})

describe('a member read off an object literal no template can read (#4159)', () => {
  const source = `
    'use client'
    export function C(props: { rows: string[] }) {
      const K = 'late'
      const BASE = { spread: 'from base' }
      const api = {
        label: 'l', n: -2, off: false, none: null, late: 'first', over: 'first', dyn: 'first', kept: 'first',
        ...BASE, [K]: 'computed', get over() { return 'getter' },
        inner: { deep: 'd', get size() { return props.rows.length } },
        count() { return props.rows.length }, get size() { return props.rows.length },
      }
      const later = { a: 'first', ...props.extra, f() {} }
      return <p>{api.label}</p>
    }
  `
  const inline = (expr: string) => inliner(source)(expr)

  test('a scalar entry reads as the value JavaScript reads there: the last one wins', () => {
    expect(inline('api.label')).toBe('"l"')
    expect(inline('api.n')).toBe('-2')
    expect(inline('api.off')).toBe('false')
    expect(inline('api.none')).toBe('null')
    expect(inline('api.spread')).toBe('"from base"')
    expect(inline('api.late')).toBe('"computed"')
    expect(inline('api.inner.deep')).toBe('"d"')
    expect(inline('api.missing')).toBe('undefined')
    expect(inline('api.label.length')).toBe('"l".length')
  })

  test.each(['api.count()', 'api.size', 'api.over', "api['count']()", 'api.inner.size', 'api.toString', 'later.missing'])(
    'leaves %s as written, for checkUnreadableReads', (expr) => {
      expect(inline(expr).replace(/"/g, "'")).toBe(expr)
    },
  )

  // Nothing shows the spread holds the key, so the written entry is the answer.
  test('an entry before a spread of a prop reads as written', () => {
    expect(inline('later.a')).toBe('"first"')
  })

  test('the const read whole, a shadowed name and a callback param stay as written', () => {
    expect(inline('api')).toBe('api')
    expect(inliner(source, ['api'])('api.label')).toBe('api.label')
    expect(inline('props.rows.map(api => api.label)')).toBe('props.rows.map(api => api.label)')
  })
})
