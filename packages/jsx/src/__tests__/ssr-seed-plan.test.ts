// Backend-neutral SSR seed plan (`computeSsrSeedPlan`, attached to
// `IRMetadata.ssrSeedPlan` by `buildMetadata`). The plan ports the
// derived/refuse/env-reader scope analysis the template adapters' seed paths
// perform, so these tests pin the decision rules against metadata built by
// the real pipeline (`analyzeComponent` + `buildMetadata`).

import { describe, test, expect, expectTypeOf } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { TestAdapter } from '../adapters/test-adapter'
import { compileJSX, buildMetadata } from '../compiler'
import { UNDEFINED_SENTINEL } from '../ssr-defaults'
import { computeSsrSeedPlan, type SsrSeedPlan, type SsrSeedStep } from '../ssr-seed-plan'

function planFor(source: string, componentName?: string): SsrSeedPlan {
  const ctx = analyzeComponent(source, 'test.tsx', componentName)
  const plan = buildMetadata(ctx).ssrSeedPlan
  expect(plan).toBeDefined()
  return plan!
}

function step(plan: SsrSeedPlan, name: string): SsrSeedStep {
  const found = plan.steps.find(s => s.name === name)
  expect(found).toBeDefined()
  return found!
}

test('the plan exposes exactly the five seed kinds', () => {
  expectTypeOf<SsrSeedStep['kind']>().toEqualTypeOf<'env-reader' | 'derived' | 'static' | 'unread' | 'refuse'>()
})

test('empty callback-method seeds settle static for both in-scope and unbound callback bodies', () => {
  const source = `
    'use client'
    import { createMemo, createSignal } from '@barefootjs/client'
    function Example(props: { term: string }) {
      const [entries] = createSignal<string[]>([])
      const matches = (entry: string, term: string) => entry.includes(term)
      const filtered = createMemo(() => entries().filter(entry => matches(entry, props.term)))
      const first = createMemo(() => entries().find(entry => entry === props.term))
      return <p>{filtered()}{first()}</p>
    }
  `
  const result = compileJSX(source, 'test.tsx', { adapter: new TestAdapter(), outputIR: true })
  const ir = JSON.parse(result.files.find(file => file.type === 'ir')!.content)
  const plan = ir.metadata.ssrSeedPlan as SsrSeedPlan
  expect(step(plan, 'filtered')).toMatchObject({ kind: 'static', value: [], serverRead: true })
  expect(step(plan, 'first')).toMatchObject({
    kind: 'static', value: UNDEFINED_SENTINEL, encoding: 'undefined-members', serverRead: true,
  })
})

describe('computeSsrSeedPlan', () => {
  test('an applied callback default must have a provable seed value', () => {
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function App(props: { value: number }) {
        const [seed] = createSignal([undefined].map((item = props.value) => item).join(''))
        return <p>{seed()}</p>
      }
    `)
    expect(step(plan, 'seed')).toMatchObject({ kind: 'refuse', reason: 'unsupported-shape' })
  })

  test('getter aliases seed after their prop-derived memo, including alias hops', () => {
    const plan = planFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      function App(props: { count: number }) {
        const [n] = createSignal(1.5)
        const total = createMemo(() => n() + props.count)
        const totalAlias = total
        const secondAlias = totalAlias
        return <p>{totalAlias()}{secondAlias()}</p>
      }
    `)
    expect(plan.steps.map(s => s.name)).toEqual(['n', 'total', 'totalAlias', 'secondAlias'])
    for (const name of ['totalAlias', 'secondAlias']) {
      const alias = step(plan, name)
      expect(alias.kind).toBe('derived')
      if (alias.kind === 'derived') {
        expect(alias.parsed).toEqual({ kind: 'call', optional: false, callee: { kind: 'identifier', name: 'total' }, args: [] })
        expect(alias.frees).toContain('total')
      }
    }
  })

  test('env signal (aliased) → env-reader step; derived memo over it', () => {
    const plan = planFor(`
      'use client'
      import { createMemo, createSearchParams } from '@barefootjs/client'
      function List() {
        const [sp] = createSearchParams()
        const sort = createMemo(() => sp().get('sort') ?? 'date')
        return <p>{sort()}</p>
      }
    `)

    const sp = step(plan, 'sp')
    expect(sp.kind).toBe('env-reader')
    if (sp.kind === 'env-reader') {
      expect(sp.reader.canonicalName).toBe('searchParams')
      expect(sp.reader.key).toBe('search')
    }

    const sort = step(plan, 'sort')
    expect(sort.kind).toBe('derived')
    if (sort.kind === 'derived') {
      expect(sort.origin).toBe('memo')
      expect(sort.frees).toEqual(['sp'])
      expect(sort.expr).toBe("sp().get('sort') ?? 'date'")
      expect(sort.parsed).toBeDefined()
    }
  })

  test('chained memos in a props-object component: declaration order, scope accumulates', () => {
    const plan = planFor(`
      'use client'
      import { createMemo, createSearchParams } from '@barefootjs/client'
      function List(props: { items: { tag: string; name: string }[] }) {
        const [sp] = createSearchParams()
        const tag = createMemo(() => sp().get('tag') ?? '')
        const visible = createMemo(() => props.items.filter((p) => p.tag === tag()))
        return <ul>{visible().map((i) => <li>{i.name}</li>)}</ul>
      }
    `)

    expect(plan.baseScope).toContain('props')
    expect(plan.steps.map(s => s.name)).toEqual(['sp', 'tag', 'visible'])

    expect(step(plan, 'tag').kind).toBe('derived')
    const visible = step(plan, 'visible')
    expect(visible.kind).toBe('derived')
    if (visible.kind === 'derived') {
      for (const free of visible.frees) {
        expect(['props', 'tag']).toContain(free)
      }
    }
  })

  test('forward reference to a later memo → refuse; the later memo itself is derived', () => {
    const plan = planFor(`
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      function C() {
        const [n, setN] = createSignal(1)
        const early = createMemo(() => late() + 1)
        const late = createMemo(() => n() * 2)
        return <p>{early()}</p>
      }
    `)

    expect(step(plan, 'early')).toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
    expect(step(plan, 'late').kind).toBe('derived')
  })

  test('self reference → refuse (name enters scope only after its own step)', () => {
    const plan = planFor(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      function C() {
        const loop = createMemo(() => loop())
        return <p>{loop()}</p>
      }
    `)

    expect(step(plan, 'loop').kind).toBe('refuse')
  })

  test('shadowed callback param leaking as an outer free identifier → refuse', () => {
    const plan = planFor(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      function C(props: { items: { ok: boolean }[] }) {
        const bad = createMemo(() => props.items.filter((p) => p.ok) && p)
        return <p>{bad()}</p>
      }
    `)

    expect(step(plan, 'bad').kind).toBe('refuse')
  })

  test('module string const counts as base scope; memo referencing it is derived', () => {
    const plan = planFor(`
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      const activeCls = 'text-bold'
      function C() {
        const [on, setOn] = createSignal(false)
        const cls = createMemo(() => on() ? activeCls : 'text-dim')
        return <p class={cls()}>x</p>
      }
    `, 'C')

    expect(plan.baseScope).toContain('activeCls')
    const cls = step(plan, 'cls')
    expect(cls.kind).toBe('derived')
    if (cls.kind === 'derived') {
      expect(cls.frees).toContain('on')
      expect(cls.frees).toContain('activeCls')
    }
  })

  test('block-bodied memo → derived from its fold (#3523)', () => {
    const plan = planFor(`
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      function C() {
        const [on, setOn] = createSignal(false)
        const label = createMemo(() => {
          const v = on()
          return v ? 'yes' : 'no'
        })
        return <p>{label()}</p>
      }
    `)

    const label = step(plan, 'label')
    expect(label.kind).toBe('derived')
    if (label.kind === 'derived') expect(label.frees).toContain('on')
  })

  test('block-bodied memo that does not fold → refuse', () => {
    const plan = planFor(`
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      function C() {
        const [on, setOn] = createSignal(false)
        const label = createMemo(() => {
          let n = 0
          for (const x of [1, 2]) n += x
          return on() ? n : 0
        })
        return <p>{label()}</p>
      }
    `)

    const label = step(plan, 'label')
    expect(label).toMatchObject({ kind: 'refuse', origin: 'memo', reason: 'statement-body' })
  })

  test.each([
    ["(label = 'inner') => label"],
    ["(label = 'inner') => { const k = label\n return k }"],
  ])('memo callback with a parameter → refuse: %s', (callback) => {
    const plan = planFor(`
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      function C({ label }: { label: string }) {
        const [on] = createSignal(false)
        const m = createMemo(${callback})
        return <p>{m()}{on() ? 'y' : 'n'}</p>
      }
    `)
    expect(step(plan, 'm')).toMatchObject({ kind: 'refuse', reason: 'unsupported-shape' })
  })

  test('block memo with a /* @client */ directive → refuse', () => {
    const plan = planFor(`
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      function C() {
        const [date] = createSignal<Date | undefined>(undefined)
        const label = createMemo(() => {
          const d = date()
          if (!d) return 'none'
          return /* @client */ d.toLocaleDateString('en-US')
        })
        return <p>{label()}</p>
      }
    `)
    expect(step(plan, 'label').kind).toBe('refuse')
  })

  test('object-literal body → derived (#2696: value-position object literal, isSupportedValue)', () => {
    // Was `refuse` before `checkSupport` gained its `pos` parameter — a
    // memo's WHOLE body is a value position (an assignment, never a
    // render), so an object literal there is exactly the shape
    // `isSupportedValue` now admits (every property value — here `n()` —
    // is itself supported).
    const plan = planFor(`
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      function C() {
        const [n, setN] = createSignal(1)
        const obj = createMemo(() => ({ value: n() }))
        return <p>{obj().value}</p>
      }
    `)

    const obj = step(plan, 'obj')
    expect(obj.kind).toBe('derived')
    if (obj.kind === 'derived') {
      expect(obj.origin).toBe('memo')
      expect(obj.frees).toEqual(['n'])
    }
  })

  test('literal signal init carries its static value', () => {
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C() {
        const [v, setV] = createSignal('b')
        return <p>{v()}</p>
      }
    `)

    const v = step(plan, 'v')
    expect(v).toMatchObject({ kind: 'static', origin: 'signal', value: 'b' })
    expect(v).not.toHaveProperty('constant')
  })

  test('a constant with an undefined member survives the plan JSON round trip', () => {
    const plan = planFor(`import { createSignal } from '@barefootjs/client'
      function Example() {
        const [data] = createSignal({ missing: undefined, payload: { $undef: true } })
        return <p>{data().missing}</p>
      }`)
    expect(step(JSON.parse(JSON.stringify(plan)), 'data')).toMatchObject({
      kind: 'static',
      encoding: 'undefined-members',
      value: { missing: { $undef: true }, payload: { $$undef: true } },
    })
  })

  test('prop-derived signal init → derived with the prop free', () => {
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function Toggle(props: { defaultOn?: boolean }) {
        const [on, setOn] = createSignal(props.defaultOn ?? false)
        return <button aria-pressed={on()}>t</button>
      }
    `)

    expect(plan.baseScope).toContain('props')
    const on = step(plan, 'on')
    expect(on.kind).toBe('derived')
    if (on.kind === 'derived') {
      expect(on.origin).toBe('signal')
      expect(on.frees).toEqual(['props'])
    }
  })

  test('prop-derived signal init THROUGH a component-scope const (#2685 review): still derived, resolves to the prop free', () => {
    // Pre-fix, `mid` (a component-scope const, not part of `baseScope`)
    // was a free identifier `classify` couldn't find in `available`, so
    // this step fell to `refuse` — no adapter emits an in-template
    // recompute for it at all (a DIFFERENT, worse-than-#2669 defect: even
    // with `propName` restored on the manifest side, an absent caller prop
    // would render permanently empty instead of the signal's own
    // `'Default'`). `resolveThroughLocalConsts` inlines `mid` to
    // `props.defaultOn` before classification, so this now derives exactly
    // like the direct-access form above.
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function Toggle(props: { defaultOn?: boolean }) {
        const mid = props.defaultOn
        const [on, setOn] = createSignal(mid ?? false)
        return <button aria-pressed={on()}>t</button>
      }
    `)

    const on = step(plan, 'on')
    expect(on.kind).toBe('derived')
    if (on.kind === 'derived') {
      expect(on.origin).toBe('signal')
      // The RESOLVED free set names `props` (what the inlined form reads),
      // never the intermediate const `mid` — a consumer emitting `on`'s
      // seed line never needs to know `mid` existed.
      expect(on.frees).toEqual(['props'])
    }
  })

  test('a seed calling a zero-param local arrow helper derives through its body (#3562)', () => {
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { mode?: string; label?: string }) {
        const isWide = () => props.mode === 'wide'
        const [shown] = createSignal(isWide() ? props.label : 'narrow')
        return <p>{shown()}</p>
      }
    `)
    const shown = step(plan, 'shown')
    expect(shown.kind).toBe('derived')
    if (shown.kind === 'derived') expect(shown.frees).toEqual(['props'])
  })

  test('a helper whose body a callback param would capture stays refuse (#3562)', () => {
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { items: string[]; tag?: string }) {
        const tag = props.tag
        const matches = () => tag === 'x'
        const [n] = createSignal(props.items.filter(tag => matches()).length)
        return <p>{n()}</p>
      }
    `)
    expect(step(plan, 'n').kind).toBe('refuse')
  })

  test.each([
    ['an async arrow', 'const helper = async () => props.flag'],
    ['a generator function', 'const helper = function* () { return props.flag }'],
    ['a body that mutates state', 'let n = 0\n        const helper = () => (n += 1)'],
  ])('a helper call to %s stays refuse (#3562 review)', (_label, decl) => {
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { flag?: boolean }) {
        ${decl}
        const [shown] = createSignal(helper() ? 'yes' : 'no')
        return <p>{shown()}</p>
      }
    `)
    expect(step(plan, 'shown').kind).toBe('refuse')
  })

  test('a helper that takes params is not inlined at a call site (#3562)', () => {
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { mode?: string }) {
        const is = (m: string) => props.mode === m
        const [wide] = createSignal(is('wide'))
        return <p>{String(wide())}</p>
      }
    `)
    expect(step(plan, 'wide').kind).toBe('refuse')
  })

  test('multi-hop const chain THROUGH TWO component-scope consts (#2685 review): still derived', () => {
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { x?: number }) {
        const a = props.x
        const b = a
        const [count, setCount] = createSignal(b ?? 1)
        return <p>{count()}</p>
      }
    `)

    const count = step(plan, 'count')
    expect(count.kind).toBe('derived')
    if (count.kind === 'derived') {
      expect(count.frees).toEqual(['props'])
    }
  })

  test('const chain that bottoms out on an UNAVAILABLE name → refuse (fails safe, not a wrong substitution)', () => {
    // `mid` inlines to `laterMemo`, a memo declared AFTER `on` in source —
    // per the plan's ordering guarantee, `laterMemo` is not yet in
    // `available` when `on` is classified, so this must stay `refuse`
    // exactly like a direct forward-reference would (mirrors the existing
    // "forward reference … → refuse" case above, one hop of const
    // indirection removed).
    const plan = planFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      function C() {
        const mid = laterMemo()
        const [on, setOn] = createSignal(mid ?? false)
        const laterMemo = createMemo(() => true)
        return <button aria-pressed={on()}>{laterMemo()}</button>
      }
    `)

    const on = step(plan, 'on')
    expect(on.kind).toBe('refuse')
  })

  test('a derived step reading only inlined module consts, or nothing, is constant (#3542)', () => {
    const plan = planFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      const PREFIX = 'pre'
      function C(props: { label: string }) {
        const [first] = createSignal([{ a: 'p' }].map((t) => t.a).join(','))
        const [tagged] = createSignal(PREFIX + '-x')
        const [shout] = createSignal(props.label + '!')
        const both = createMemo(() => PREFIX + first())
        return <p>{first()}{tagged()}{shout()}{both()}</p>
      }
    `)
    const constantOf = (name: string) => {
      const s = step(plan, name)
      return s.kind === 'static'
    }
    expect(constantOf('first')).toBe(true)
    expect(constantOf('tagged')).toBe(true)
    expect(constantOf('shout')).toBe(false)
    expect(constantOf('both')).toBe(false)
  })

  test('a derived candidate needs a complete stash value to stay constant', () => {
    const ctx = analyzeComponent(`
      import { createSignal } from '@barefootjs/client'
      function C() {
        const [record] = createSignal({ nested: [{ fn: () => 42 }] })
        return <p>{record().nested.length}</p>
      }
    `, 'test.tsx', 'C')
    const metadata = buildMetadata(ctx)
    // Isolate the constant guard from expression support, which currently
    // classifies a literal containing an arrow as refuse before this guard.
    const signals = metadata.signals.map(signal => ({
      ...signal, parsed: { kind: 'object-literal' as const, properties: [] },
    }))
    const plan = computeSsrSeedPlan({ ...metadata, signals })
    expect(step(plan, 'record')).toMatchObject({ kind: 'derived' })
  })

  test('only a strict static value makes a derived seed constant', () => {
    const plan = planFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      const S = 'abc'
      function C(props: { x?: string }) {
        const [v] = createSignal(S.at(1) || 'none')
        const [literal] = createSignal('a' ?? 'b')
        const [sum] = createSignal(1 + 2)
        const m = createMemo(() => props.x ?? 'k')
        return <p title={v()}>{v()}{literal()}{sum()}{m()}</p>
      }
    `)
    expect(step(plan, 'literal')).toMatchObject({ kind: 'static' })
    expect(step(plan, 'sum')).toMatchObject({ kind: 'static' })
    expect(step(plan, 'm')).toMatchObject({ kind: 'derived' })
    expect(step(plan, 'v')).toMatchObject({ kind: 'derived' })
  })

  test('a constant step the static evaluator cannot resolve is computed in-template (#3953)', () => {
    const plan = planFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      const ITEMS = ['p', 'q']
      function C() {
        const local = ['y', 'z']
        const n = createMemo(() => local.length)
        const m = createMemo(() => ITEMS.length)
        const k = createMemo(() => [1, 2, 3].filter((x) => x > 1).length)
        const [c] = createSignal([1, 2].filter((x) => x > 1).length)
        return <p>{n()}{m()}{k()}{c()}</p>
      }
    `)
    const constantOf = (name: string) => {
      const s = step(plan, name)
      return s.kind === 'static'
    }
    // `.length` of a resolved array is a static seed; a `.filter()` is not.
    expect(constantOf('n')).toBe(true)
    expect(constantOf('k')).toBe(false)
    expect(constantOf('c')).toBe(false)
    // The render walk applies the strict length proof when the memo is read.
    expect(step(plan, 'm').kind).toBe('refuse')
  })

  test('a destructure default reading an earlier prop re-binds the prop first, in parameter order (#3531)', () => {
    const plan = planFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C({ a = 'x', b = a, c = b, off = false, on = !off, plain = 1 }: { a?: string; b?: string; c?: string; off?: boolean; on?: boolean; plain?: number }) {
        const [v] = createSignal(c)
        return <p>{v()}{String(on)}{plain}</p>
      }
    `)
    expect(plan.steps.map(s => s.name)).toEqual(['b', 'c', 'on', 'v'])
    const b = step(plan, 'b')
    expect(b.kind).toBe('derived')
    if (b.kind === 'derived') {
      expect(b.origin).toBe('prop')
      expect(b.parsed).toEqual({
        kind: 'logical',
        op: '??',
        left: { kind: 'identifier', name: 'b' },
        right: { kind: 'identifier', name: 'a' },
      })
      expect(b).not.toHaveProperty('constant')
    }
    const on = step(plan, 'on')
    if (on.kind === 'derived') expect(on.expr).toBe('on ?? !off')
  })

  test('dependent prop defaults follow the reads, not the props type order (#3531)', () => {
    const plan = planFor(`
      'use client'
      function C(props: { c?: string; b?: string; a?: string }) {
        const { a = 'x', b = a, c = b } = props
        return <p>{a}{b}{c}</p>
      }
    `)
    expect(plan.steps.map(s => s.name)).toEqual(['b', 'c'])
  })

  test('a computed default reading no earlier prop re-binds the prop; literal data does not', () => {
    const plan = planFor(`
      'use client'
      const DEFAULT = 'm'
      function C({
        rows = ['y', ''].filter((rows) => rows !== ''),
        n = 'abc'.length,
        m = DEFAULT,
        lit = 'x',
        neg = -1,
        list = ['p', { q: 1 }],
        tpl = \`t\`,
        fn = () => 1,
      }: { rows?: string[]; n?: number; m?: string; lit?: string; neg?: number; list?: unknown[]; tpl?: string; fn?: () => number }) {
        return <p>{rows.length}{n}{m}{lit}{neg}{list.length}{tpl}{fn()}</p>
      }
    `)
    expect(plan.steps.map(s => s.name)).toEqual(['rows', 'n', 'm'])
    const rows = step(plan, 'rows')
    expect(rows.kind).toBe('derived')
    if (rows.kind === 'derived') {
      expect(rows.origin).toBe('prop')
      // The callback's own `rows` parameter is not a read of the prop.
      expect(rows.frees).toEqual(['rows'])
      expect(rows).not.toHaveProperty('constant')
    }
  })

  test('a computed default reading a module const that a component local shadows gets no step', () => {
    const plan = planFor(`
      const DEF = 'm'
      const OTHER = 'o'
      function C(props: { b?: string; c?: string }) {
        const { b = DEF.toUpperCase(), c = OTHER.toUpperCase() } = props
        const DEF = 'z'
        return <p>{b}{c}</p>
      }
    `)
    // \`DEF\` in the default is the component's own const (declared after
    // the destructure, so a TDZ read in JS), never the module one.
    expect(plan.steps.map(s => s.name)).toEqual(['c'])
  })
})

test('the attached plan distinguishes read and unread declarations', () => {
  const result = compileJSX(`'use client'
import { createSignal } from '@barefootjs/client'
export function Example(props: { n: number }) {
  const [shown] = createSignal(props.n)
  const [hidden] = createSignal(props.n + 1)
  return <p>{shown()}</p>
}`, 'example.tsx', { adapter: new TestAdapter(), outputIR: true })
  const plan = JSON.parse(result.files.find(f => f.type === 'ir')!.content).metadata.ssrSeedPlan
  expect(step(plan, 'shown')).toMatchObject({ serverRead: true, loc: { file: 'example.tsx', start: { line: 4 } } })
  expect(step(plan, 'hidden')).toMatchObject({ serverRead: false })
})

describe('module literal seeds', () => {
  function sample(body: string, param = 'props: { n: number }', data = '{ rows: [4, 5], label: "abc" }') {
    return planFor(`
      'use client'
      import { createMemo, createSignal } from '@barefootjs/client'
      const DATA = ${data}
      function C(${param}) {
        ${body}
        return <p>{result()}</p>
      }
    `, 'C')
  }

  test('folds nested module reads without binding the record', () => {
    const plan = sample('const result = createMemo(() => props.n + DATA.rows.length + DATA.rows[0])')
    expect(plan.baseScope).not.toContain('DATA')
    expect(step(plan, 'result')).toMatchObject({ kind: 'derived', frees: ['props'],
      parsed: { right: { kind: 'literal', value: 4 }, left: { right: { kind: 'literal', value: 2 } } } })
  })

  test('folds the length and character of a literal string member', () => {
    const plan = sample('const result = createMemo(() => props.n + DATA.label.length + DATA.label[0])')
    expect(step(plan, 'result')).toMatchObject({ kind: 'derived',
      parsed: { right: { kind: 'literal', value: 'a' }, left: { right: { kind: 'literal', value: 3 } } } })
  })

  function moduleObjectSeed(expression: string, declarations = '', data = '[{ id: 1 }]') {
    return step(sample(`${declarations}
      const [result] = createSignal(props.enabled === false ? 'disabled' : (${expression}))`,
    'props: { enabled?: boolean; x?: unknown }', data), 'result')
  }

  test.each(['===', '!==', '==', '!='])('keeps module object identity checks with %s on the stash path', op => {
    const result = moduleObjectSeed(`DATA[0] ${op} DATA[0] ? 'same' : 'different'`)
    expect(result).toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
    expect(result).not.toHaveProperty('widened')
  })

  test.each(['indexOf', 'lastIndexOf', 'includes'])('keeps module object searches with %s on the stash path', method => {
    const result = moduleObjectSeed(`DATA.${method}(DATA[0])`)
    expect(result).toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
    expect(result).not.toHaveProperty('widened')
  })

  test.each(['1', 'DATA[0].id'])('widens a folded primitive comparison against %s', right => {
    expect(moduleObjectSeed(`DATA[0].id === ${right} ? 'same' : 'different'`))
      .toMatchObject({ kind: 'derived', widened: true, frees: ['props'] })
  })

  test.each([
    { data: "{ first: 'one', second: 'two' }", key: "'first' | 'second'" },
    { data: "['one', 'two']", key: 'number' },
  ])('widens a dynamically indexed primitive comparison in $data', ({ data, key }) => {
    const plan = sample("const result = createMemo(() => DATA[props.key] === 'two' ? 'selected' : 'other')",
      `props: { key: ${key} }`, data)
    expect(step(plan, 'result')).toMatchObject({ kind: 'derived', widened: true, frees: ['props'] })
  })

  test('widens a dynamically indexed primitive compared with a reference', () => {
    const plan = sample('const result = createMemo(() => DATA.labels[props.n] === DATA.record)',
      'props: { n: number }', "{ labels: ['one', 'two'], record: { id: 1 } }")
    expect(step(plan, 'result')).toMatchObject({ kind: 'derived', widened: true, frees: ['props'] })
  })

  test('keeps identity checks between dynamically indexed module records refuse', () => {
    const plan = sample('const result = createMemo(() => DATA[props.key] === DATA[props.key])',
      "props: { key: 'first' | 'second' }", '{ first: { id: 1 }, second: { id: 2 } }')
    expect(step(plan, 'result')).toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
  })

  test.each(['indexOf', 'lastIndexOf', 'includes'])('allows %s on an array of primitives', method => {
    expect(moduleObjectSeed(`DATA.${method}('a')`, '', "['a', 'b']"))
      .toMatchObject({ kind: 'derived', widened: true, frees: ['props'] })
  })

  test.each([
    "DATA[0] === 'x'",
    "'x' !== DATA[0]",
    "DATA[0] === (props.enabled ? 'x' : 1)",
    'DATA[0] === (1 + 2)',
    'DATA[0] === !props.enabled',
    'DATA[0]',
    '(props.enabled ? DATA[0] : { id: 2 }).id',
    'props.x || DATA[0]',
    'DATA[0] && props.x',
    'props.x ?? DATA[0]',
    'DATA.filter(row => row.id === props.x)[0].id',
    'DATA.map(row => row.id).join(",")',
  ])('widens a safe reference consumer in %s', expression => {
    expect(moduleObjectSeed(expression)).toMatchObject({ kind: 'derived', widened: true, frees: ['props'] })
  })

  // Mail and analytics map over literal records. The evaluator copies the
  // record's own fields in order; neither the copy nor a later override
  // compares or coerces the source record.
  test.each([
    'DATA.map(row => ({ ...row }))',
    'DATA.map(row => ({ ...row, id: Math.round(row.id * 2) }))',
  ])('widens a map that copies a record in %s', expression => {
    expect(moduleObjectSeed(expression)).toMatchObject({ kind: 'derived', widened: true, frees: ['props'] })
  })

  test('keeps array elements spread as records on the stash path', () => {
    expect(moduleObjectSeed('DATA.map(row => ({ ...row }))', '', '[[1]]'))
      .toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
  })

  test.each([
    'DATA[0] === props.x',
    'DATA[0] !== props.x',
    'DATA[0] == 1',
    'DATA[0] != 1',
    'DATA[0] + 1',
    'DATA[0] < 1',
    'DATA[0] | 1',
    '`${DATA[0]}`',
    'String(DATA[0])',
    'String(...DATA)',
    'props.x[DATA]',
    'DATA.indexOf(1)',
    'DATA.lastIndexOf(1)',
    'DATA.includes(1)',
    'DATA[0].toString()',
    'DATA.filter(row => row)',
    'DATA.map(row => row).includes(1)',
    'DATA.map(row => ({ ...row }))[0].nested === props.x',
    '({ ...props.x, ...DATA[0] }).nested === props.x',
    '({ ...DATA[0], ...props.x }).nested === props.x',
    'DATA.concat(DATA[0])',
    '(props.enabled ? DATA[0] : props.x) + 1',
    '(props.x ?? DATA[0]) + 1',
  ])('keeps an unsafe reference consumer in %s on the stash path', expression => {
    expect(moduleObjectSeed(expression, '', '[{ id: 1, nested: { id: 2 } }]')).toMatchObject({ kind: 'refuse' })
  })

  test('keeps a reference needle on the stash path even for a primitive array', () => {
    expect(moduleObjectSeed('DATA.labels.indexOf(DATA.record)', '', "{ labels: ['a', 'b'], record: { id: 1 } }"))
      .toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
  })

  test.each([
    ["DATA[props.key] ? props.label : 'missing'", '{ first: { id: 1 }, second: 0 }'],
    ["DATA[props.key] ? props.label : 'missing'", '{ first: [1] }'],
    ['!DATA[props.key]', '{ first: { id: 1 } }'],
    ["(DATA[props.key] && true) ? props.label : 'missing'", '{ first: { id: 1 } }'],
    ["(false || DATA[props.key]) ? props.label : 'missing'", '{ first: { id: 1 } }'],
    ["(DATA[props.key] ?? false) ? props.label : 'missing'", '{ first: { id: 1 } }'],
    ["(props.flag ? DATA[props.key] : false) ? props.label : 'missing'", '{ first: { id: 1 } }'],
  ])('widens the non-empty literal reference test in %s over %s', (expression, data) => {
    const plan = sample(`const [result] = createSignal(${expression})`,
      'props: { key: string; label: string; flag: boolean }', data)
    expect(step(plan, 'result')).toMatchObject({ kind: 'derived', widened: true })
  })

  test.each([
    ["DATA[props.key] ? props.label : 'missing'", '{ first: { id: 1 }, second: {} }'],
    ["DATA[props.key] ? props.label : 'missing'", '{ first: [] }'],
    ['[] ? DATA[props.key].id : props.label', '{ first: { id: 1 } }'],
    ['!DATA[props.key]', '{ first: {} }'],
    ["(props.flag ? DATA[props.key] : []) ? props.label : 'missing'", '{ first: { id: 1 } }'],
    ["(DATA[props.key] || []) ? props.label : 'missing'", '{ first: { id: 1 } }'],
    ["({ ...props.more, ...DATA[props.key] }) ? props.label : 'missing'", '{ first: { id: 1 } }'],
    ["({ ...(props.flag ? {} : DATA[props.key]) }) ? props.label : 'missing'", '{ first: { id: 1 } }'],
    ["DATA.filter(row => row.id === props.key) ? props.label : 'missing'", "[{ id: 'first' }]"],
  ])('keeps the possibly empty literal reference test in %s over %s refuse', (expression, data) => {
    const plan = sample(`const [result] = createSignal(${expression})`,
      'props: { key: string; label: string; flag: boolean; more: Record<string, number> }', data)
    expect(step(plan, 'result'))
      .toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
  })

  test('keeps an array spread of unknown length used as a test refuse', () => {
    const plan = sample("const [result] = createSignal([...props.items] ? DATA.first.id : 'missing')",
      'props: { items: number[] }', '{ first: { id: 1 } }')
    expect(step(plan, 'result')).toMatchObject({ kind: 'refuse' })
  })

  test.each([
    'const [saved] = createSignal(DATA[0])',
    'const saved = createMemo(() => DATA[0])',
    'const saved = createMemo(() => DATA[props.enabled ? 0 : 1])',
    'const [first] = createSignal(DATA[0]); const alias = first; const saved = createMemo(() => alias())',
    'const alias = DATA[0]; const [saved] = createSignal(alias)',
  ])('keeps comparison with a getter alias on the stash path: %s', declarations => {
    expect(moduleObjectSeed("DATA[0] === saved() ? 'same' : 'different'", declarations))
      .toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
  })

  test('tracks a getter reference when only the getter reads module data', () => {
    const plan = sample(`
      const saved = createMemo(() => DATA[props.n])
      const [result] = createSignal(saved() === props.n)
    `, 'props: { n: number }', '[{ id: 1 }]')
    expect(step(plan, 'result')).toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
    expect(plan.steps.map(s => s.name)).toEqual(['result', 'saved'])
  })

  test('tracks a signal getter reference across an otherwise primitive module read', () => {
    const plan = sample(`
      const [saved] = createSignal(DATA[0])
      const [result] = createSignal(props.n === DATA[0].id ? saved() === props.n : false)
    `, 'props: { n: number }', '[{ id: 1 }]')
    expect(step(plan, 'result')).toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
  })

  test('a getter seeded from a prop is not a literal reference', () => {
    const plan = sample(`
      const [saved] = createSignal(props.n)
      const [result] = createSignal(saved() === DATA[0].id)
    `, 'props: { n: number }', '[{ id: 1 }]')
    expect(step(plan, 'result')).toMatchObject({ kind: 'derived', widened: true, frees: ['saved'] })
  })

  test('projects a primitive property of a literal-derived getter', () => {
    const plan = sample(`
      const saved = createMemo(() => DATA[props.n])
      const [result] = createSignal(saved().id + 1)
    `, 'props: { n: number }', '[{ id: 1 }]')
    expect(step(plan, 'result')).toMatchObject({ kind: 'derived', widened: true, frees: ['saved'] })
    expect(plan.steps.map(s => s.name)).toEqual(['saved', 'result'])
  })

  test('keeps loose equality over a module array on the stash path', () => {
    expect(moduleObjectSeed("DATA[0] == '1' ? 'same' : 'different'", '', '[[1]]'))
      .toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
  })

  test('keeps a conditional with a reference branch compared with a reference refuse', () => {
    expect(moduleObjectSeed('(props.enabled ? DATA[0] : 0) === DATA[0]'))
      .toMatchObject({ kind: 'refuse', reason: 'unbound-name' })
  })

  test('respects prop, getter and callback parameter shadowing', () => {
    const prop = sample('const result = createMemo(() => DATA.rows.length)', '{ DATA }: { DATA: { rows: number[] } }')
    expect(step(prop, 'result')).toMatchObject({ kind: 'derived', frees: ['DATA'] })
    const signal = sample('const [DATA] = createSignal(props.n); const result = createMemo(() => DATA() + 1)')
    expect(step(signal, 'result')).toMatchObject({ kind: 'derived', frees: ['DATA'] })
    const cb = sample('const result = createMemo(() => DATA.rows.map(DATA => DATA + props.n))')
    expect(step(cb, 'result')).toMatchObject({ kind: 'derived', frees: ['props'],
      parsed: { args: [{ body: { left: { kind: 'identifier', name: 'DATA' } } }] } })
  })

  test('excludes reassigned module data', () => {
    const plan = sample('DATA = { rows: [] }; const result = createMemo(() => DATA.rows.length + props.n)')
    expect(step(plan, 'result').kind).toBe('refuse')
  })

  test('excludes a constant reassigned at module scope', () => {
    const plan = planFor(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      const DATA = [1, 2]
      DATA = [3]
      function C(props: { n: number }) {
        const result = createMemo(() => props.n + DATA.length)
        return <p>{result()}</p>
      }
    `, 'C')
    expect(step(plan, 'result').kind).toBe('refuse')
  })

  test('places an earlier memo before its signal consumer only when needed', () => {
    const plan = sample('const m = createMemo(() => props.n); const [result] = createSignal(m())')
    expect(plan.steps.map(s => s.name)).toEqual(['m', 'result'])
    expect(step(plan, 'result')).toMatchObject({ kind: 'derived', frees: ['m'] })
    const independent = sample('const m = createMemo(() => props.n); const [result] = createSignal(props.n)')
    expect(independent.steps.map(s => s.name)).toEqual(['result', 'm'])
  })

  test('orders transitive memo dependencies and leaves a cycle in its old order', () => {
    const chain = sample('const a = createMemo(() => props.n); const b = createMemo(() => a()); const [result] = createSignal(b())')
    expect(chain.steps.map(s => s.name)).toEqual(['a', 'b', 'result'])
    const cycle = sample('const a = createMemo(() => result()); const [result] = createSignal(a())')
    expect(cycle.steps.map(s => s.name)).toEqual(['result', 'a'])
    expect(step(cycle, 'result').kind).toBe('refuse')
  })
})
