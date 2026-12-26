/**
 * `planTextDisplay` and `planTextChild` over what a child's declaration says
 * (#3824): which JSX children the compiler tells every adapter to print as
 * items, as a value that may be a boolean, or as one that may be a number. One component per case, so each
 * read goes through the metadata the analyzer really collects.
 */
import { describe, expect, test } from 'bun:test'
import { TestAdapter } from '../adapters/test-adapter.ts'
import { collectOperandTyping } from '../adapters/operand-typing.ts'
import { planTextChild, planTextDisplay } from '../adapters/primitive-plan.ts'
import { computedConstContext } from '../adapters/computed-const.ts'
import { compileJSX } from '../compiler.ts'
import { stringifyParsedExpr } from '../expression-parser.ts'
import { walkTemplatePositions, type TemplatePosition } from '../template-position-walk.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import type { ComponentIR } from '../types.ts'

const TYPES = `
type Tags = string[]
type Rows = Row[]
type Loop = (string | Loop)[]
interface Named { tags: string[] }
interface Row extends Named { id: string; label: string }
const TAGS = ['a', 'b']
const GRID = [['a'], ['b']]
const META = { tags: ['a'], label: 'l' }
const LABEL = 'l'
const Theme = createContext(['a'])
const OBJECTS = [{ id: 1 }]
`

/** The last text child of `T`, compiled from `child` with `props` and `body`. */
function textChild(child: string, props = '{}', body = '', types = '') {
  const adapter = new TestAdapter()
  let ir: ComponentIR | undefined
  const generate = adapter.generate.bind(adapter)
  adapter.generate = (component, options) => {
    ir = component
    return generate(component, options)
  }
  compileJSX(
    `'use client'
import { createContext, createMemo, createSignal, useContext } from '@barefootjs/client'
${TYPES}${types}
export function T(props: ${props}) {
  ${body}
  return <div>${child}</div>
}`,
    'T.tsx',
    { adapter },
  )
  const component = BindingScope.forComponent('props')
  const positions: TemplatePosition[] = []
  walkTemplatePositions(ir!.root, p => { if (p.role === 'text') positions.push(p) }, component)
  const { expr, scope } = positions.at(-1)!
  return { expr, typing: collectOperandTyping(ir!.metadata).at(scope ?? component), metadata: ir!.metadata }
}

const display = (...args: Parameters<typeof textChild>) => {
  const { expr, typing } = textChild(...args)
  return planTextDisplay(expr, typing)
}

describe('an array child plans as items', () => {
  test.each([
    ['a prop', '{props.xs}', '{ xs: string[] }'],
    ['an optional prop', '{props.xs}', '{ xs?: string[] }'],
    ['a nullable prop', '{props.xs}', '{ xs: string[] | null }'],
    ['a union with a string', '{props.xs}', '{ xs: string | string[] }'],
    ['a tuple', '{props.xs}', '{ xs: [string, number] }'],
    ['a readonly array', '{props.xs}', '{ xs: readonly string[] }'],
    ['a readonly tuple', '{props.xs}', '{ xs: readonly [string, string] }'],
    ['an alias', '{props.xs}', '{ xs: Tags }'],
    ['a recursive alias', '{props.xs}', '{ xs: Loop }'],
    ['a member of a named type', '{props.o.tags}', '{ o: Named }'],
    ['an inherited member', '{props.o.tags}', '{ o: Row }'],
    ['a member of a nullable object', '{props.o?.tags}', '{ o: Named | null }'],
    ['a member behind an optional object', '{props.o.next?.tags}', '{ o: { next?: Named } }'],
    ['a member of an element', '{props.o.rows[0].tags}', '{ o: { rows: Named[] } }'],
    ['an element of a nested array', '{props.xs[0]}', '{ xs: string[][] }'],
    ['.at() of a nested array', '{props.xs.at(-1)}', '{ xs: string[][] }'],
    ['a ?? operand', "{props.a ?? ['x']}", '{ a?: string }'],
    ['a || operand', "{props.xs || 'none'}", '{ xs?: string[] }'],
    ['an array literal', "{['a', props.a]}", '{ a: string }'],
    ['filter', "{props.xs.filter(x => x !== 'a')}", '{ xs: string[] }'],
    ['slice of an array', '{props.xs.slice(1)}', '{ xs: string[] }'],
    ['split', "{props.s.split(',')}", '{ s: string }'],
    ['a module const', '{TAGS}', '{}'],
    ['a member of an object const', '{META.tags}', '{}'],
    ['an element of a const', '{GRID[0]}', '{}'],
  ])('%s', (_name, child, props) => {
    expect(display(child, props)).toBe('items')
  })

  test.each([
    ['a signal', '{s()}', "const [s, setS] = createSignal(['a'])"],
    ['a signal seeded from a prop', '{s()}', 'const [s, setS] = createSignal(props.xs)'],
    ['a memo of a memo', '{n()}', 'const m = createMemo(() => props.xs)\n  const n = createMemo(() => m())'],
    ['a memo whose last operand is a string', '{m()}', "const m = createMemo(() => props.on ? props.xs : 'none')"],
    ['a component const', '{ys}', 'const ys = props.xs'],
    ['a component const named like a module const', '{LABEL}', 'const LABEL = props.xs'],
    ['a context whose default is an array', '{t}', 'const t = useContext(Theme)'],
  ])('%s', (_name, child, body) => {
    expect(display(child, '{ xs: string[]; on: boolean }', body)).toBe('items')
  })

  test.each([
    ['a row field', '{props.rows.map(r => <i key={r.id}>{r.tags}</i>)}'],
    ['a destructured row field', '{props.rows.map(({ id, tags }) => <i key={id}>{tags}</i>)}'],
    ['a member of a destructured tuple row', '{props.pairs.map(([k, vs]) => <i key={k}>{vs}</i>)}'],
    ['a preamble local', '{props.rows.map(r => { const t = r.tags; return <i key={r.id}>{t}</i> })}'],
    ['a row of a signal seeded with a literal', '{items().map(r => <i key={r.id}>{r.tags}</i>)}'],
  ])('%s', (_name, child) => {
    expect(display(child, '{ rows: Rows; pairs: [string, string[]][] }', "const [items, setItems] = createSignal([{ id: '1', tags: ['a'] }])")).toBe('items')
  })
})

describe('a child that is no known array keeps its display', () => {
  test.each([
    ['an untyped prop', '{props.xs}', '{ xs: any }', 'plain'],
    ['an unknown prop', '{props.xs}', '{ xs: unknown }', 'plain'],
    ['a string', '{props.s}', '{ s: string }', 'plain'],
    ['slice of a string', '{props.s.slice(1)}', '{ s: string }', 'plain'],
    ['join', "{props.xs.join(',')}", '{ xs: string[] }', 'plain'],
    ['a template literal', '{`${props.xs}`}', '{ xs: string[] }', 'plain'],
    ['length', '{props.xs.length}', '{ xs: string[] }', 'plain'],
    ['an element of a flat array', '{props.xs[0]}', '{ xs: string[] }', 'plain'],
    ['the left of a comparison', '{props.xs.length > 0}', '{ xs: string[] }', 'empty'],
    ['a string member of an object const', '{META.label}', '{}', 'plain'],
    ['a boolean', '{props.on}', '{ on: boolean }', 'empty'],
    ['a boolean beside an untyped value', '{(props.n > 1) || props.v}', '{ n: number; v: any }', 'display'],
  ] as const)('%s', (_name, child, props, expected) => {
    expect(display(child, props)).toBe(expected)
  })

  test('a row parameter shadows an outer array of its name', () => {
    expect(display('{props.ids.map(TAGS => <i key={TAGS}>{TAGS}</i>)}', '{ ids: string[] }')).toBe('plain')
  })

  test('a const whose initializer only starts with an array literal', () => {
    expect(display('{k}', '{ s: string }', "const k = ['a', 'b'].includes(props.s) ? 'known' : 'other'")).toBe('plain')
    expect(display('{n()}', '{ n: number }', 'const n = createMemo(() => [1, 2].length + props.n)')).toBe('plain')
  })

  test('a component const shadows an array module const of its name', () => {
    expect(display('{TAGS}', '{ s: string }', 'const TAGS = props.s')).toBe('plain')
  })

  test('aliases that share members do not multiply', () => {
    const chain = Array.from({ length: 40 }, (_, i) => `type N${i} = N${i + 1} | { l: N${i + 1}; r: N${i + 1} }`)
    const { expr, typing } = textChild('{props.s}', '{ s: string; node: N0 }', '', [...chain, 'type N40 = string | N0'].join('\n'))
    const start = performance.now()
    expect(planTextDisplay(expr, typing)).toBe('plain')
    expect(performance.now() - start).toBeLessThan(1000)
  })

  test('names that read each other settle', () => {
    expect(display('{a()}', '{}', 'const a = createMemo(() => b())\n  const b = createMemo(() => a())')).toBe('plain')
  })
})

describe('planTextChild', () => {
  const lowered = (child: string, body = '') => {
    const { expr, typing, metadata } = textChild(child, '{ xs?: string[] }', body)
    return stringifyParsedExpr(planTextChild(expr, typing, computedConstContext(metadata, name => typing.scope.isBound(name))).parsed)
  }

  test('an array const reads its initializer in every operand', () => {
    expect(lowered('{TAGS}')).toBe('["a", "b"]')
    expect(lowered('{props.xs ?? TAGS}')).toBe('props.xs ?? ["a", "b"]')
  })

  test('a const no template can print keeps its name instead of refusing', () => {
    expect(lowered('{OBJECTS}')).toBe('OBJECTS')
  })
})

describe('a boolean or number the operand facts do not type (#3824)', () => {
  const PROPS = '{ cfg: { on?: boolean; max: number; label: string; mixed: string | boolean; any: any; inner: { on: boolean; max: number }; flags: Record<string, boolean>; rows: { id: string; on: boolean; max: number }[] } }'
  const plan = (child: string, body = '') => {
    const { expr, typing } = textChild(child, PROPS, body)
    const { display, mayBeNumber } = planTextChild(expr, typing, null)
    return { display, mayBeNumber }
  }

  test.each([
    ['a member', '{props.cfg.on}', ''],
    ['a union member', '{props.cfg.mixed}', ''],
    ['a nested member', '{props.cfg.inner.on}', ''],
    ['a ?? operand', "{props.cfg.on ?? 'none'}", ''],
    ['a || operand', "{props.cfg.on || 'none'}", ''],
    ['the left of &&', '{(props.cfg.on && props.cfg.label) ?? props.cfg.label}', ''],
    ['a component const', '{on}', 'const on = props.cfg.on'],
    ['a destructured object', '{cfg.on}', 'const { cfg } = props'],
    ['a signal', '{s()}', 'const [s, setS] = createSignal(props.cfg.on)'],
    ['a memo typed by its fallback', '{m()}', "const m = createMemo(() => props.cfg.on ?? 'none')"],
  ])('%s that may be a boolean displays by value', (_name, child, body) => {
    expect(plan(child, body)).toEqual({ display: 'display', mayBeNumber: false })
  })

  test.each([
    ['a member', '{props.cfg.max}', ''],
    ['a nested member', '{props.cfg.inner.max}', ''],
    ['a ?? operand', "{props.cfg.max ?? 'none'}", ''],
    ['a memo typed by its fallback', '{m()}', "const m = createMemo(() => props.cfg.max ?? 'none')"],
    ['a row field', '{props.cfg.rows.map(r => <i key={r.id}>{r.max}</i>)}', ''],
  ])('%s that may be a number says so', (_name, child, body) => {
    expect(plan(child, body)).toEqual({ display: 'plain', mayBeNumber: true })
  })

  test.each([
    ['a string member', '{props.cfg.label}'],
    ['an untyped member', '{props.cfg.any}'],
    ['a member of an untyped member', '{props.cfg.any.on}'],
    ['a Record value', '{props.cfg.flags.on}'],
    ['the object itself', '{props.cfg.inner}'],
  ])('%s keeps its text sink', (_name, child) => {
    expect(plan(child)).toEqual({ display: 'plain', mayBeNumber: false })
  })

  test('a row parameter shadows the prop of its name', () => {
    expect(plan('{props.cfg.rows.map(cfg => <i key={cfg.id}>{cfg.id}</i>)}', 'const { cfg } = props').display).toBe('plain')
  })
})
