// Static SSR-defaults extraction (issue #1416).
//
// The extractor walks an IRMetadata produced by `buildMetadata` and
// returns the JSON-encodable seed map the build pipeline embeds in
// each manifest entry. We assert it covers the three patterns that
// matter end-to-end for the Mojo scaffold:
//
//   - Prop destructure defaults (`variant = 'default'`) for UI
//     registry components.
//   - The rest-props bag (`...props`) modeled as an empty hash.
//   - Signal initial values whose only free identifier is the props
//     parameter (`createSignal(props.initial ?? 99)`), and memo
//     computations that derive from those signals (`count() * 2`).

import { describe, test, expect } from 'bun:test'
import { evaluateSeeds, UNRESOLVED, extractSsrDefaults, deriveStashFromDefaults, encodeUndefinedMembers, decodeUndefinedMembers } from '../ssr-defaults'
import type { SsrDefault } from '../ssr-defaults'
import { analyzeComponent } from '../analyzer'
import { buildMetadata, compileJSX } from '../compiler'
import { TestAdapter } from '../adapters/test-adapter'

function metadataFor(source: string, componentName?: string) {
  const ctx = analyzeComponent(source, 'test.tsx', componentName)
  return buildMetadata(ctx)
}

describe('strict evaluation of callbacks on empty arrays', () => {
  function seed(expression: string) {
    const metadata = metadataFor(`
      import { createMemo, createSignal } from '@barefootjs/client'
      const EMPTY: number[] = []
      function Example(props: { rows: number[] }) {
        const [rows] = createSignal<number[]>([])
        const empty = createMemo(() => EMPTY)
        const value = createMemo(() => ${expression})
        return <p>{value()}</p>
      }
    `)
    return evaluateSeeds(metadata, { strict: true }).memos.get('value')
  }

  test.each([
    ['filter', []], ['map', []], ['flatMap', []],
    ['some', false], ['every', true], ['find', undefined], ['findLast', undefined],
    ['findIndex', -1], ['findLastIndex', -1],
  ])('%s skips an unbound call in the callback body', (method, expected) => {
    for (const receiver of ['[]', 'rows()', 'empty()', 'EMPTY']) {
      expect(seed(`${receiver}.${method}(row => unknown(row, props.rows))`)).toEqual(expected)
    }
    for (const receiver of ['[1]', 'props.rows']) {
      expect(seed(`${receiver}.${method}(row => unknown(row))`)).toBe(UNRESOLVED)
    }
  }, 30_000)

  test('skips callback parameter initialization and block bodies', () => {
    expect(seed('[].map(function ({ v } = unknown()) { throw new Error(v) })')).toEqual([])
  })

  test('evaluates a supported map callback on a non-empty array', () => {
    expect(seed('[1].map(row => row + 1)')).toEqual([2])
  })

  test.each([
    '[].filter()', '[].map(0)', '[].map(makeCallback())',
    '[].map(row => row, unknown())', '[].map(row => row, ...[])',
    '[].forEach(row => row)', '[].reduce((a, b) => a + b)', '[].reduceRight((a, b) => a + b)',
  ])('leaves %s unresolved', expression => {
    expect(seed(expression)).toBe(UNRESOLVED)
  })
})

describe('evaluateSeeds modes', () => {
  const cases = [
    ['props.x ?? 5', '', 5, UNRESOLVED],
    ["ROWS.find(r => r.on)?.v ?? 'none'", "const ROWS = [{ on: false, v: 'a' }, { on: true, v: 'b' }]", 'none', UNRESOLVED],
    ["S.at(1) || 'none'", "const S = 'abc'", 'none', UNRESOLVED],
    ['n', 'let n = 1; n = 2', UNRESOLVED, UNRESOLVED],
    ['B', 'let n = 1; n = 2; const B = n', UNRESOLVED, UNRESOLVED],
    ['B', 'const n = 1; const B = n', 1, 1],
    ['undefined.x', '', undefined, UNRESOLVED],
    ["undefined['x']", '', undefined, UNRESOLVED],
    ['1 + 2', '', 3, 3],
    ["'a' ?? 'b'", '', 'a', 'a'],
    ["null ?? 'b'", '', 'b', 'b'],
    ["0 || 'b'", '', 'b', 'b'],
    ['() => 42', '', 42, UNRESOLVED],
    ['[() => 42][0]', '', 42, UNRESOLVED],
    ['({ f: () => 42 }).f', '', UNRESOLVED, UNRESOLVED],
    ['f', 'const f = () => 42', 42, UNRESOLVED],
    ['literal()', '', 7, 7],
  ] as const

  for (const [expression, declarations, lenient, strict] of cases) {
    test(expression, () => {
      const metadata = metadataFor(`
        import { createSignal } from '@barefootjs/client'
        ${declarations}
        function Example(props: { x?: number }) {
          function literal() { return 3 + 4 }
          const [value, setValue] = createSignal(${expression})
          return <p>{value()}</p>
        }
      `, 'Example')
      expect(evaluateSeeds(metadata).signals.get('value')).toBe(lenient)
      expect(evaluateSeeds(metadata, { strict: true }).signals.get('value')).toBe(strict)
    })
  }

  test.each([
    ["{ label: 'ok', fn: () => 42 }", { label: 'ok', fn: UNRESOLVED }],
    ['{ nested: [{ f: () => 42 }] }', { nested: [{ f: UNRESOLVED }] }],
    ['{ nested: [1, () => 42] }', { nested: [1, UNRESOLVED] }],
  ] as const)('strict evaluation keeps the shape of %s', (source, expected) => {
    const metadata = metadataFor(`
      import { createSignal } from '@barefootjs/client'
      function Example() {
        const [value] = createSignal(${source})
        return <p>{value()}</p>
      }
    `)
    expect(evaluateSeeds(metadata, { strict: true }).signals.get('value')).toEqual(expected)
  })

  test.each([
    ['1 < 2', true], ["'b' <= 'a'", false], ['2 > 2', false], ["'aa' >= 'a'", true],
    ['({}).toString ? 1 : 2', UNRESOLVED], ["({})['toString'] ? 1 : 2", UNRESOLVED],
    ['1 < props.x', UNRESOLVED], ["1 < '2'", UNRESOLVED],
    ['void 0', undefined], ["(void 0) ?? 'a'", 'a'],
    ['Math.round(2.5)', 3], ['Math.floor(-1.2)', -2], ['Math.ceil(1.2)', 2],
    ['Math.trunc(-1.9)', -1], ['Math.abs(-4)', 4], ['Math.min(4, 1)', 1], ['Math.max(1, 4)', 4],
    ['Math.abs(-0)', UNRESOLVED], ['1e308 * 1e308', UNRESOLVED], ['-0', UNRESOLVED],
    ['Math.round(-0.1)', UNRESOLVED], ["Math.abs('1')", UNRESOLVED], ['Math.min()', UNRESOLVED],
    ['Math.floor(NaN)', UNRESOLVED], ['Math.max(1e309)', UNRESOLVED],
    ['[1, 2].map(() => false)', [false, false]], ['[1].map((x, i) => 7)', [7]],
    ['[1].map((x, i) => i)', UNRESOLVED], ['[1].map(() => { return 7 })', [7]],
    ['[1].map(x => { return x })', UNRESOLVED],
    ["[0, '', false, null, undefined].map((x = 7) => x)", [0, '', false, null, 7]],
    ["[undefined, undefined].map((value = 'ready') => value)", ['ready', 'ready']],
    ['[1].map((x = props.x) => x)', [1]],
    ['[undefined].map((x = props.x) => x)', UNRESOLVED],
    ['[undefined].map((x = x) => x)', UNRESOLVED],
    ["Object.values({ 8: 'b', 1: 'a', end: 'c' }).reduce((s, n) => s + n, '')", 'abc'],
    ['Object.values({}).reduce((s, n) => s + n, 0)', 0],
    ['Object.values({ a: false, b: true }).reduce((s, n) => s || n, false)', true],
    ['Object.values(props.x).reduce((s, n) => s + n, 0)', UNRESOLVED],
    ['new Date(2020, 0, 15).getMonth()', 0],
    ['new Date(2020, 1, props.x).getDate()', UNRESOLVED],
    ['new Date().getDate()', UNRESOLVED],
  ] as const)('strict vocabulary: %s', (expression, expected) => {
    const metadata = metadataFor(`import { createSignal } from '@barefootjs/client'
      function Example(props: { x: number }) {
        const [value] = createSignal(${expression})
        return <p>{value()}</p>
      }`)
    expect(evaluateSeeds(metadata, { strict: true }).signals.get('value')).toEqual(expected)
  })

  test('an unresolved opaque memo keeps its original stash fallback', () => {
    const metadata = metadataFor(`import { createMemo } from '@barefootjs/client'
      function Example(props: { x: string }) {
        const v = createMemo(() => {
          const parts: string[] = []
          if (props.x) parts.push(props.x)
          return parts.length > 0 ? parts.join(' ') : 'none'
        })
        return <p>{v()}</p>
      }`)
    expect(evaluateSeeds(metadata, { strict: true }).memos.get('v')).toBe(UNRESOLVED)
    expect(extractSsrDefaults(metadata)?.v).toEqual({ value: null })
  })

  test('a component binding can shadow the global Math object', () => {
    const metadata = metadataFor(`import { createSignal } from '@barefootjs/client'
      function Example({ Math }: { Math: { abs(n: number): number } }) {
        const [value] = createSignal(Math.abs(-4))
        return <p>{value()}</p>
      }`)
    expect(evaluateSeeds(metadata, { strict: true }).signals.get('value')).toBe(UNRESOLVED)
  })

  const memoCases = [
    ["() => [() => false].map(fn => fn() ? 'yes' : 'no')", ['no'], UNRESOLVED],
    ["() => [() => false].map(outer => outer() ? 'yes' : 'no')", ['yes'], UNRESOLVED],
    ['() => [() => false].map(fn => fn())', [false], UNRESOLVED],
    ['() => [() => false].filter(fn => fn())', UNRESOLVED, UNRESOLVED],
    ['() => [() => false].find(fn => fn())', UNRESOLVED, UNRESOLVED],
    ['() => [() => false].some(fn => fn())', UNRESOLVED, UNRESOLVED],
    ['() => [() => false].every(fn => fn())', UNRESOLVED, UNRESOLVED],
    ['() => { const arr = [() => false]; return arr[0]() }', UNRESOLVED, UNRESOLVED],
    ["() => { const arr = [() => false]; return arr.at(0) ? 'a' : 'b' }", UNRESOLVED, UNRESOLVED],
    ['() => { const arr = [() => false]; return `${arr[0]}` }', 'false', UNRESOLVED],
    ['() => { const arr = [() => false]; return !arr[0] }', true, UNRESOLVED],
    ['() => { const arr = [() => false]; return typeof arr[0] }', UNRESOLVED, UNRESOLVED],
    ['() => { const obj = { fn: () => false }; return obj.fn() }', UNRESOLVED, UNRESOLVED],
    ["() => { const obj = { fn: () => false }; return obj.fn ? 'a' : 'b' }", UNRESOLVED, UNRESOLVED],
    ['() => { const obj = { fn: () => false }; return ({ ...obj }).fn }', UNRESOLVED, UNRESOLVED],
    ['() => { const obj = { fn: () => false }; return Object.keys(obj).length }', UNRESOLVED, UNRESOLVED],
    ['() => [[() => false]].join()', 'false', UNRESOLVED],
    ['() => [() => false, 7][1]', 7, 7],
    ['() => [missing, 7][1]', UNRESOLVED, UNRESOLVED],
    ['() => () => 42', 42, UNRESOLVED],
    ['() => { return () => 1 }', 1, UNRESOLVED],
    ['() => 42', 42, 42],
    ['() => { const v = 1; return v }', 1, 1],
  ] as const

  for (const [computation, lenient, strict] of memoCases) {
    test(`memo ${computation}`, () => {
      const metadata = metadataFor(`
        import { createMemo } from '@barefootjs/client'
        function Example() {
          function outer() { return true }
          const value = createMemo(${computation})
          return <p>{value()}</p>
        }
      `)
      expect(evaluateSeeds(metadata).memos.get('value')).toEqual(lenient)
      expect(evaluateSeeds(metadata, { strict: true }).memos.get('value')).toEqual(strict)
    })
  }

  test('prop read in a memo block', () => {
    const metadata = metadataFor(`
      import { createMemo } from '@barefootjs/client'
      function Example(props: { on?: boolean }) {
        const value = createMemo(() => { const v = props.on; return v ? 'ON' : 'OFF' })
        return <p>{value()}</p>
      }
    `)
    expect(evaluateSeeds(metadata).memos.get('value')).toBe('OFF')
    expect(evaluateSeeds(metadata, { strict: true }).memos.get('value')).toBe(UNRESOLVED)
  })

  test('bare destructured prop with a literal default', () => {
    const metadata = metadataFor(`
      import { createSignal } from '@barefootjs/client'
      function Example({ n = 3 }: { n?: number }) {
        const [value, setValue] = createSignal(n)
        return <p>{value()}</p>
      }
    `)
    expect(evaluateSeeds(metadata).signals.get('value')).toBeUndefined()
    expect(evaluateSeeds(metadata, { strict: true }).signals.get('value')).toBe(UNRESOLVED)
  })

  test('stash defaults for a prop, signal and dependent memo', () => {
    const metadata = metadataFor(`
      import { createSignal, createMemo } from '@barefootjs/client'
      function Example(props: { n?: number; x?: number }) {
        const { n = 3 } = props
        const [value, setValue] = createSignal(props.x ?? 5)
        const doubled = createMemo(() => value() * 2)
        return <p>{n}{doubled()}</p>
      }
    `)
    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.n).toEqual({ propName: 'n', value: 3 })
    expect(defaults?.value).toEqual({ value: 5 })
    expect(defaults?.doubled).toEqual({ value: 10 })
  })
})

describe('extractSsrDefaults', () => {
  test('destructured prop defaults extract literal values', () => {
    const metadata = metadataFor(`
      function Badge({
        variant = 'default',
        asChild = false,
        className = '',
        ...props
      }: { variant?: string; asChild?: boolean; className?: string }) {
        return <span className={className} {...props}>x</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults).toBeDefined()
    expect(defaults?.variant).toEqual({ propName: 'variant', value: 'default' })
    expect(defaults?.asChild).toEqual({ propName: 'asChild', value: false })
    expect(defaults?.className).toEqual({ propName: 'className', value: '' })
    expect(defaults?.props).toEqual({ isRestProps: true, value: {} })
  })

  test('signal initial value with `?? <literal>` extracts the RHS', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function Counter(props: { initial?: number }) {
        const [count, setCount] = createSignal(props.initial ?? 99)
        return <p>{count()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults).toBeDefined()
    expect(defaults?.count).toEqual({ value: 99 })
  })

  test('seeds a bare-props prop a signal initializer reads (`props.initial`)', () => {
    // The #1297 prop-derived seeding lowers `createSignal(props.initial ?? 0)`
    // to a *bare scalar* recompute in the template (`my $count = ($initial
    // // 0)`), so `$initial` must be a stash var or Perl strict aborts with
    // `Global symbol "$initial" requires explicit package name`. The
    // bare-props-arg form previously skipped all props; this regression
    // guards that the referenced prop is now seeded (as undef → the
    // recompute's `?? 0` supplies the real fallback).
    const metadata = metadataFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      function Counter(props: { initial?: number }) {
        const [count, setCount] = createSignal(props.initial ?? 0)
        const doubled = createMemo(() => count() * 2)
        return <p>{count()}{doubled()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.count).toEqual({ value: 0 })
    expect(defaults?.doubled).toEqual({ value: 0 })
    expect(defaults?.initial).toEqual({ propName: 'initial' })
  })

  test('a prop with no default has no `value` key; one with a default keeps it, even when null (U1)', () => {
    const metadata = metadataFor(`
      'use client'
      function Chip({ c, size = 'md', none = null }: { c?: string; size?: string; none?: string | null }) {
        return <p className={size}>{c}{none}</p>
      }
    `)
    // The manifest text is what every runtime reads (`toEqual` would not tell
    // a missing key from an `undefined` one).
    expect(JSON.parse(JSON.stringify(extractSsrDefaults(metadata)))).toEqual({
      c: { propName: 'c' },
      size: { propName: 'size', value: 'md' },
      none: { propName: 'none', value: null },
    })
    expect('value' in (extractSsrDefaults(metadata)?.c ?? {})).toBe(false)
  })

  test('seeds every declared bare-props prop, including direct template reads (#2126)', () => {
    // Template-stash adapters flatten `props.label` to the bare scalar
    // `$label` even when no signal/memo references it (`<%= $label %>` in
    // the body), so a prop the caller forgets to pass must still exist in
    // the stash. Every prop declared on the props type gets an entry —
    // not just the ones a signal / memo initializer reads.
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function Greeting(props: { label?: string }) {
        const [n, setN] = createSignal(0)
        return <div><p>{props.label}</p><button onClick={() => setN(n() + 1)}>{n()}</button></div>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.label).toEqual({ propName: 'label' })
    expect(defaults?.n).toEqual({ value: 0 })
  })

  test('self-derived signal collision (#2669, shape A): entry stays a PROP entry, not the evaluated signal value', () => {
    // `props.label` and the signal getter `label` share a name — the
    // bare-props-arg form is the only shape where this collides (a
    // destructured-arg `function C({ label })` + `const [label] = ...`
    // is a JS redeclaration error, so it can't happen there). The
    // emitted template reads the stash var `label` as the RAW caller
    // prop and OVERWRITES it with the derived signal value under that
    // SAME name (`{% set label = (label if label is defined else
    // 'Default') %}`). Seeding the stash with the pre-fix `{ value:
    // 'Default' }` (the EVALUATED signal value, discarding `propName`)
    // means a caller-passed `label` can never win — production seeds
    // 'Default', the template sees a non-none value, and keeps it. The
    // fix: this entry must stay a PROP entry (`propName` set, `value:
    // null`) so the template's own `?? 'Default'` guard supplies the
    // real fallback, and a caller-supplied prop still wins via
    // `propName`.
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { label?: string }) {
        const [label, setLabel] = createSignal(props.label ?? 'Default')
        return <span>{label()}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.label).toEqual({ propName: 'label' })
  })

  test('self-derived signal collision (#2669, shape B): non-idempotent derivation must not seed the pre-fix double-applied value', () => {
    // `(props.count ?? 1) * 2` is NOT idempotent: seeding the stash with
    // the pre-fix EVALUATED value (2, for no caller prop) makes the
    // template's own recompute apply the `* 2` a second time (`2 * 2 =
    // 4`) — wrong even with no caller props at all. Pin that the entry
    // is the RAW-prop shape (no `value`), not `{ value: 2 }`.
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { count?: number }) {
        const [count, setCount] = createSignal((props.count ?? 1) * 2)
        return <span>{count()}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.count).toEqual({ propName: 'count' })
  })

  test('self-derived memo collision (#2669): the same rule applies to a memo whose computation derives from a same-named prop', () => {
    // Same collision, memo flavor: `createMemo(() => (props.label ??
    // 'Default') + n())` — the memo's OWN name (`label`) is the
    // template variable the emitted template both reads (raw prop) and
    // overwrites (derived memo value). `n` is an unrelated ordinary
    // signal and must be unaffected (plain `{ value }` entry, no
    // `propName`).
    const metadata = metadataFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      function C(props: { label?: string }) {
        const [n, setN] = createSignal(0)
        const label = createMemo(() => (props.label ?? 'Default') + n())
        return <span>{label()}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.label).toEqual({ propName: 'label' })
    expect(defaults?.n).toEqual({ value: 0 })
  })

  test('literal-seeded collision has distinct raw-prop and internal-signal defaults', () => {
    // Same-named `label` getter and `label` prop, but the signal's OWN
    // initializer does NOT derive from `props.label` (it's a plain
    // string literal) — the JSX body separately reads `label()` AND
    // `props.label`. Analysis separates the local binding before IR is
    // built, so the prop keeps its caller-facing seed while the signal
    // remains an internal entry without `propName`.
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { label?: string }) {
        const [label, setLabel] = createSignal('sig')
        return <span>{label()}{props.label}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.label).toEqual({ propName: 'label' })
    expect(defaults?.[metadata.signals[0].getter]).toEqual({ value: 'sig' })
  })

  test('self-derived signal collision THROUGH a component-scope const (#2685 review): entry stays a PROP entry', () => {
    // One hop of pure indirection past #2669's shape A: `referencesOwnProp`
    // (built on `collectPropRefs`) only saw a DIRECT `props.<name>` access
    // in the initializer — a `const mid = props.label` sitting between the
    // prop read and `createSignal(mid ?? 'Default')` defeated the
    // detection, so this entry regressed to the pre-#2669 `{ value:
    // 'Default' }` shape (no `propName`) even after the #2669 fix landed.
    // Same fix, widened: `collectPropRefsTransitive` now looks through
    // component-scope const locals.
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { label?: string }) {
        const mid = props.label
        const [label, setLabel] = createSignal(mid ?? 'Default')
        return <span>{label()}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.label).toEqual({ propName: 'label' })
  })

  test('self-derived memo collision THROUGH a component-scope const (#2685 review)', () => {
    const metadata = metadataFor(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      function C(props: { label?: string }) {
        const mid = props.label
        const label = createMemo(() => mid ?? 'Default')
        return <span>{label()}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.label).toEqual({ propName: 'label' })
  })

  test('multi-hop const chain resolves transitively (#2685 review): `const a = props.x; const b = a`', () => {
    // Two hops of indirection (`b` reads `a`, `a` reads `props.x`) — the
    // signal here is named `count`, a DIFFERENT name from the prop `x`, so
    // this exercises the bare-props safety net's transitive resolution
    // (not the self-derivation `propName` collision path above): `x` must
    // still be seeded, or the template-stash adapters' bare-scalar
    // recompute for `x` aborts at render time (#1297/#2126).
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { x?: number }) {
        const a = props.x
        const b = a
        const [count, setCount] = createSignal(b ?? 1)
        return <span>{count()}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.count).toEqual({ value: 1 })
    expect(defaults?.x).toEqual({ propName: 'x' })
  })

  test('safety-net seeding sees a prop through a component-scope const (#2685 review)', () => {
    // The #1297/#2126 bare-props safety net (`collectPropRefs` at the
    // bottom of `extractSsrDefaults`) only saw a DIRECT `props.X` access
    // too — this is that same gap, single hop: `const mid = props.initial;
    // createSignal(mid ?? 0)` misses seeding `initial`, which is a
    // `Global symbol "$initial" requires explicit package name` render
    // abort on Perl-strict backends. `count` (the signal's own name) is
    // unrelated to `initial`, so this is NOT the self-collision path —
    // purely the safety net.
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function Counter(props: { initial?: number }) {
        const mid = props.initial
        const [count, setCount] = createSignal(mid ?? 0)
        return <p>{count()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.count).toEqual({ value: 0 })
    expect(defaults?.initial).toEqual({ propName: 'initial' })
  })

  test('NEGATIVE (#2685 review): a const NOT derived from props keeps the signal-wins behavior', () => {
    // Same-named `label` getter and `label` prop, wrapped in a const — but
    // the const's OWN value doesn't read `props` at all, so
    // `collectPropRefsTransitive` must NOT report a collision here. Must
    // stay the plain evaluated-signal-value shape with no `propName` — the
    // const-chain widening only ever ADDS prop references it finds by
    // actually walking through `props.X`, never invents one.
    //
    // (The value is `'sig'`: a component-scope const that evaluates without
    // reading a prop is bound for the signal seeds and memo bodies, #3721.
    // The `propName`-detection walk this test pins is independent of it.)
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { label?: string }) {
        const mid = 'sig'
        const [label, setLabel] = createSignal(mid)
        return <span>{label()}{props.label}</span>
      }
    `)

    // Not self-derived, so the analyzer renames the getter apart from the
    // prop (`separateSignalPropBindings`): the signal keeps a plain entry
    // under its own name, and the prop keeps its prop entry.
    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.bfSignal_label).toEqual({ value: 'sig' })
    expect(defaults?.label).toEqual({ propName: 'label' })
  })

  test('aliased destructured prop (#2460): `propName` is the CALLER-facing key, not the local binding', () => {
    // `{ n: count }` — the caller passes `n`, the template variable (and
    // stash entry key) is the local binding `count`. The manifest
    // consumer (`_derive_stash_from_defaults` in the Perl runtime) reads
    // the caller's props by `propName`, so `propName` must be `n`, not
    // `count` — using the local name here silently drops the caller's
    // value (the stash entry falls back to the static `value`, `null`).
    const metadata = metadataFor(`
      function Badge({ text, n: count }: { text: string; n: number }) {
        return <span>{text}:{count}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults).toBeDefined()
    // Keyed by the LOCAL binding (the template variable name)...
    expect(defaults?.count).toEqual({ propName: 'n' })
    // ...but `propName` is the CALLER-facing key.
    expect(defaults?.text).toEqual({ propName: 'text' })
  })

  test('aliased destructured prop with a default (#2460): `propName` still resolves to the source key', () => {
    const metadata = metadataFor(`
      function Badge({ n: count = 7 }: { n?: number }) {
        return <span>{count}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.count).toEqual({ propName: 'n', value: 7 })
  })

  test('un-aliased destructured prop (regression): `propName` equals the local name', () => {
    const metadata = metadataFor(`
      function Badge({ text, n }: { text: string; n: number }) {
        return <span>{text}:{n}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.n).toEqual({ propName: 'n' })
    expect(defaults?.text).toEqual({ propName: 'text' })
  })

  test('bare-props-form BODY-destructured default (#2943) seeds the evaluated default, not null', () => {
    // Before #2943, `extractPropsFromTypeMembers` built `propsParams` from
    // the TYPE annotation alone, with no notion of a body destructure's
    // own default — this entry seeded `value: null` regardless, and every
    // non-Hono template adapter's presence-guard classification omitted
    // the attribute entirely instead of falling back to `'none'`. The
    // analyzer now overlays the default directly onto `propsParams`
    // (`collectConstant`), so this is the SAME code path as the
    // parameter-destructured "destructured prop defaults" test above —
    // just reached through a body destructure instead.
    const metadata = metadataFor(`
      function Foo(props: { label?: string }) {
        const { label = 'none' } = props
        return <div data-label={label} />
      }
    `)
    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.label).toEqual({ propName: 'label', value: 'none' })
  })

  test('bare-props-form BODY-destructured RENAMED default (#2943): two entries, each correctly classified', () => {
    // `const { label: text = 'none' } = props` — `label` remains a real,
    // separately-classified binding (no default of its own: a bare
    // `props.label` read elsewhere in the same component still needs its
    // own presence guard / stash entry), and `text` gets its OWN entry
    // with `propName: 'label'` (the caller-facing key) and the evaluated
    // default. `deriveStashFromDefaults` then seeds `text` from the
    // caller's `label` when supplied, else `'none'` — never from `text`
    // itself (`props` has no `text` key at all).
    const metadata = metadataFor(`
      function Foo(props: { label?: string }) {
        const { label: text = 'none' } = props
        return <div data-label={text} />
      }
    `)
    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.label).toEqual({ propName: 'label' })
    expect(defaults?.text).toEqual({ propName: 'label', value: 'none' })

    expect(deriveStashFromDefaults(defaults!, { label: 'named' })).toMatchObject({ text: 'named' })
    expect(deriveStashFromDefaults(defaults!, {})).toMatchObject({ text: 'none' })
  })

  test('bare-props-form body-destructure rename (#2788) seeds the SSR stash under the LOCAL name', () => {
    // `function Foo(props: Props) { const { children: kids } = props }` —
    // propsParams here comes from the TYPE annotation and has no notion of
    // the body-level rename, so the template-stash reads a LOCAL `kids`
    // that pass-1 seeding would otherwise never populate. The safety-net
    // loop in `extractSsrDefaults` (backed by `resolveBodyDestructuredPropAliases`)
    // exists specifically to also seed the entry under `kids`.
    const metadata = metadataFor(`
      function Foo(props: { children?: string }) {
        const { children: kids } = props
        return <span>{kids}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.children).toEqual({ propName: 'children' })
    expect(defaults?.kids).toEqual(defaults?.children)
  })

  // Pullfrog review (PR #2941): `resolveBodyDestructuredPropAliases` is now
  // a filtered view over `resolveBodyPropAliases`, which excludes `let`
  // bindings and mutated locals — a restriction that's correct for the
  // LIVE client-JS rewrite (`rewriteBodyAliasReads`) but has no bearing on
  // this SSR-stash safety net, which only needs the declaration-time
  // local↔caller-key mapping. Without `requireLiveRewriteSafe: false`
  // threaded through, a `let`-declared rename would silently lose its
  // stash entry here — a reintroduction of #2788 for that one shape.
  test('bare-props-form body-destructure rename via `let` (#2788 regression guard) still seeds the SSR stash', () => {
    const metadata = metadataFor(`
      function Foo(props: { children?: string }) {
        let { children: kids } = props
        return <span>{kids}</span>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.children).toEqual({ propName: 'children' })
    expect(defaults?.kids).toEqual(defaults?.children)
  })

  test('memo derived from a signal evaluates through the chain', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      function Counter(props: { initial?: number }) {
        const [count, setCount] = createSignal(props.initial ?? 5)
        const doubled = createMemo(() => count() * 2)
        return <p>{doubled()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults).toBeDefined()
    expect(defaults?.count).toEqual({ value: 5 })
    expect(defaults?.doubled).toEqual({ value: 10 })
  })

  test('block-body memo with an early-return guard folds to the default-state branch (#1897)', () => {
    // The data-table `sortedData` shape: a `/* @client */`-guarded sort
    // whose early return yields the unsorted module-const array when the
    // sort-key signal is at its initial (null) value. The SSR default is
    // that early-return array, not `null` — the `if (!key)` guard is
    // taken because `sortKey()` resolves to its seeded `null` initial.
    const metadata = metadataFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      const rows = [{ id: 'a' }, { id: 'b' }]
      function Table() {
        const [sortKey, setSortKey] = createSignal<string | null>(null)
        const sorted = createMemo(() => {
          const key = sortKey()
          if (!key) return rows
          return /* @client */ [...rows].sort((a, b) => a.id < b.id ? -1 : 1)
        })
        return <ul>{sorted().map(r => <li>{r.id}</li>)}</ul>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.sorted).toEqual({ value: [{ id: 'a' }, { id: 'b' }] })
  })

  test('a block-memo local the evaluator cannot resolve shadows an outer name (#3981)', () => {
    // `label` inside the block is the local, not the module const: with its
    // initializer unresolved, the memo has no static value.
    const metadata = metadataFor(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      import { lookup } from './lookup'
      const label = 'fallback'
      const other = 'kept'
      function Foo() {
        const m = createMemo(() => { const label = lookup(); return label })
        const n = createMemo(() => { const { other } = lookup(); return other })
        const k = createMemo(() => { const v = 'a'; const label = v + 'b'; return label })
        return <p>{m()}{n()}{k()}</p>
      }
    `)
    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.m).toEqual({ value: null })
    expect(defaults?.n).toEqual({ value: null })
    expect(defaults?.k).toEqual({ value: 'ab' })
  })

  test('a local declared in an `if` block ends with the block; a `var` is hoisted (#3981)', () => {
    const metadata = metadataFor(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      import { lookup } from './lookup'
      const label = 'fallback'
      const w = 'outer'
      function Foo() {
        const a = createMemo(() => { if (true) { const label = JSON.stringify('branch') } return label })
        const b = createMemo(() => { if (true) { const label = 'x' } return label })
        const c = createMemo(() => { if (true) { const label = lookup(); return label } return 'z' })
        const d = createMemo(() => { if (true) { if (true) { const label = 'x' } return label } return 'n' })
        const e = createMemo(() => { if (true) { const { label } = lookup() } return label })
        const f = createMemo(() => { if (true) { var v = 'a' } return v })
        const g = createMemo(() => { if (false) { var w = 'a' } return w ?? 'none' })
        const h = createMemo(() => { if (true) { const label = 'x'; if (true) return label } return 'n' })
        const i = createMemo(() => { for (const x of [1]) { const label = 'x' } return label })
        return <p>{a()}{b()}{c()}{d()}{e()}{f()}{g()}{h()}{i()}</p>
      }
    `)
    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.a).toEqual({ value: 'fallback' })
    expect(defaults?.b).toEqual({ value: 'fallback' })
    expect(defaults?.c).toEqual({ value: null })
    expect(defaults?.d).toEqual({ value: 'fallback' })
    expect(defaults?.e).toEqual({ value: 'fallback' })
    expect(defaults?.f).toEqual({ value: 'a' })
    expect(defaults?.g).toEqual({ value: 'none' })
    expect(defaults?.h).toEqual({ value: 'x' })
    // Any other statement leaves the memo unresolved, as before.
    expect(defaults?.i).toEqual({ value: null })
  })

  test('a `var` without an initializer keeps the value its name holds (#3981)', () => {
    // The review's repro: `flag` is the hoisted `var`, so the guard is taken,
    // and the bare `var value` in it must not clear `'ready'`.
    const metadata = metadataFor(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      import { lookup } from './lookup'
      const flag = true
      const label = 'fallback'
      const v = 'outer'
      function Foo() {
        const m = createMemo(() => {
          var value = 'ready'
          if (flag === undefined) { var value }
          if (false) { var flag = false }
          return value ?? 'fallback'
        })
        const a = createMemo(() => { var v = 'a'; var v; return v })
        const b = createMemo(() => { var v = 'a'; var v = 'b'; return v })
        const c = createMemo(() => { var v; return v ?? 'none' })
        const d = createMemo(() => { let x; return x })
        const e = createMemo(() => { if (true) { var { q } = lookup() } return q })
        const f = createMemo(() => { if (true) return v ?? 'none'; for (const i of [1]) { var v = 'a' } })
        const g = createMemo(() => { if (true) return v ?? 'none'; for (var v = 'a'; ;) break })
        const h = createMemo(() => { if (true) return v ?? 'none'; switch (lookup()) { case 1: var v = 'a' } })
        const i = createMemo(() => { if (true) return v ?? 'none'; try { lookup() } catch (err) { var v = 'a' } })
        const j = createMemo(() => { const k = () => { var label = 'inner'; return label }; return label })
        return <p>{m()}{a()}{b()}{c()}{d()}{e()}{f()}{g()}{h()}{i()}{j()}</p>
      }
    `)
    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.m).toEqual({ value: 'ready' })
    expect(defaults?.a).toEqual({ value: 'a' })
    expect(defaults?.b).toEqual({ value: 'b' })
    expect(defaults?.c).toEqual({ value: 'none' })
    // A `let` without an initializer stays unresolved, as before.
    expect(defaults?.d).toEqual({ value: null })
    // A destructuring `var` is unresolved, so it shadows.
    expect(defaults?.e).toEqual({ value: null })
    // A `var` in a loop, `switch` or `catch` is hoisted too; one in a
    // nested function is that function's own.
    expect(defaults?.f).toEqual({ value: 'none' })
    expect(defaults?.g).toEqual({ value: 'none' })
    expect(defaults?.h).toEqual({ value: 'none' })
    expect(defaults?.i).toEqual({ value: 'none' })
    expect(defaults?.j).toEqual({ value: 'fallback' })
  })

  test('non-evaluable initials yield null (caller falls back at render time)', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { lookup } from './lookup'
      function Foo() {
        const [s, setS] = createSignal(lookup())
        return <p>{s()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.s).toEqual({ value: null })
  })

  test('no props / signals / memos → undefined (no entry in manifest)', () => {
    const metadata = metadataFor(`
      function Empty() {
        return <p>hello</p>
      }
    `)

    expect(extractSsrDefaults(metadata)).toBeUndefined()
  })

  test('numeric arithmetic flows through evaluation', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      function Bar(props: { a?: number }) {
        const [count, setCount] = createSignal(props.a ?? 3)
        const squared = createMemo(() => count() * count())
        return <p>{squared()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.count).toEqual({ value: 3 })
    expect(defaults?.squared).toEqual({ value: 9 })
  })

  // (#checkbox) A className memo interpolating module string consts — incl. a
  // `[...].join(' ')` const — plus `props.className ?? ''` resolves to a
  // concrete string so the SSR `class="..."` renders the full token list
  // (Checkbox's `classes` memo). Without seeding module consts / evaluating
  // `.join`, the memo collapsed to `null` and the class attribute rendered
  // empty.
  test('module-const + join template-literal className memo resolves to a string', () => {
    const metadata = metadataFor(`
      'use client'
      import { createMemo } from '@barefootjs/client'
      const base = 'a b'
      const states = ['c', 'd'].join(' ')
      function Box(props: { tone?: string }) {
        const classes = createMemo(() => \`\${base} \${states} \${props.className ?? ''} tail\`)
        return <button class={classes()}>x</button>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    // props.className is undefined → `?? ''` → '' → 'a b c d  tail' (the double
    // space mirrors Hono's empty-className interpolation).
    expect(defaults?.classes).toEqual({ value: 'a b c d  tail' })
  })

  // #2698 review: a property access on a non-plain-object base (an array
  // element bound by `.map()`) must refuse (UNRESOLVED), not silently read
  // `undefined` via `hasOwnProperty` — an array exposes prototype members
  // (`.map`, `.filter`, …) that aren't own properties, so the old guard
  // (`typeof !== 'object'`) let arrays through and misreported them as a
  // real `undefined` value instead of an unrepresentable read.
  test('.map() body property-access on an ARRAY element is UNRESOLVED, not undefined', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C() {
        const [x] = createSignal([[1, 2], [3, 4]].map(t => t.foo))
        return <p>{x()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    // UNRESOLVED aborts the whole `.map()` (not a per-element `null`) —
    // resultToJsonable renders the abort as the same `null` a genuinely
    // undefined value would, but the two paths reach it differently: this
    // pin exists to keep the array case going through the abort path.
    expect(defaults?.x).toEqual({ value: null })
  })

  test('.map() body property-access on a PLAIN-OBJECT element still resolves a missing key to undefined', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C() {
        const [x] = createSignal([{ a: 1 }, {}].map(t => t.a))
        return <p>{x()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    // Unlike the array case, a missing key on a plain object resolves that
    // ONE element to `undefined` and the `.map()` keeps going — it does not
    // abort the whole computation. The manifest spells the `undefined`
    // element with the `{"$undef": true}` sentinel.
    expect(defaults?.x).toEqual({ value: [1, { $undef: true }] })
  })

  test('an `undefined` array element or object member is the `$undef` sentinel, apart from `null`', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C() {
        const [a] = createSignal([undefined, null, 'x'])
        const [o] = createSignal({ a: null, b: undefined, n: { c: undefined } })
        return <p>{a()}{o()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.a).toEqual({ value: [{ $undef: true }, null, 'x'] })
    expect(defaults?.o).toEqual({ value: { a: null, b: { $undef: true }, n: { c: { $undef: true } } } })
    // The manifest is JSON: the sentinel survives it, and a present key stays present.
    expect(JSON.parse(JSON.stringify(defaults?.o))).toEqual({ value: { a: null, b: { $undef: true }, n: { c: { $undef: true } } } })
  })

  // #2813 (pullfrog nitpick on the PR fixing it): a bare local-const alias
  // of a signal getter must be seeded under its OWN name too, alongside
  // the getter's — a template-stash adapter's `.map()` loop over
  // `items__alias()` looks up the stash entry by that name, which the
  // getter-name-only seeding above never creates.
  test('a bare local-const alias of a signal getter is seeded under the alias name too', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C() {
        const [items] = createSignal([1, 2, 3])
        const items__alias = items
        return <ul>{items__alias().map(n => <li key={n}>{n}</li>)}</ul>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.items).toEqual({ value: [1, 2, 3] })
    expect(defaults?.items__alias).toEqual({ value: [1, 2, 3] })
  })

  test('a multi-hop local-const alias chain resolves through every link', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C() {
        const [items] = createSignal([1, 2, 3])
        const hop1 = items
        const hop2 = hop1
        return <ul>{hop2().map(n => <li key={n}>{n}</li>)}</ul>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.items).toEqual({ value: [1, 2, 3] })
    expect(defaults?.hop1).toEqual({ value: [1, 2, 3] })
    expect(defaults?.hop2).toEqual({ value: [1, 2, 3] })
  })

  test('a getter alias shares the ORIGIN entry object, including a self-derivation-collision propName shape', () => {
    // The origin signal's OWN name collides with the prop its initializer
    // derives from (#2669), so its entry is a propName-carrying prop
    // entry, not a plain `{ value }` — the alias must share that exact
    // shape (same object reference), not re-derive a plain value entry.
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { label?: string }) {
        const [label] = createSignal(props.label ?? 'Default')
        const labelAlias = label
        return <p>{labelAlias()}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.label).toEqual({ propName: 'label' })
    expect(defaults?.labelAlias).toBe(defaults?.label)
  })

  test('a getter alias sharing its origin entry is encoded once', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C() {
        const [value] = createSignal<Record<string, unknown>>({ gone: undefined, payload: { $undef: true } })
        const alias = value
        return <p>{JSON.stringify(alias())}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.alias).toBe(defaults?.value)
    expect(defaults?.value).toEqual({ value: { gone: { $undef: true }, payload: { $$undef: true } } })
    expect(decodeUndefinedMembers(defaults?.alias?.value)).toEqual({ gone: undefined, payload: { $undef: true } })
  })

  // #2924 review follow-up (pullfrog nitpick on the PR fixing the setter
  // case): the setter-symmetric shape of the #2813 getter-alias test above
  // — a bare local-const alias of a signal SETTER must be seeded under its
  // own name too, not just the setter's own name.
  test('a bare local-const alias of a signal setter is seeded under the alias name too', () => {
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C() {
        const [count, setCount] = createSignal(5)
        const setCountAlias = setCount
        return <button onClick={() => setCountAlias(6)}>{count()}</button>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.setCount).toEqual({ value: null })
    expect(defaults?.setCountAlias).toEqual({ value: null })
  })

  test('a default reading an earlier prop seeds null, so the template applies it (#3531)', () => {
    const metadata = metadataFor(`
      function C({ off = false, on = !off }: { off?: boolean; on?: boolean }) {
        return <p>{String(on)}</p>
      }
    `)

    const defaults = extractSsrDefaults(metadata)
    expect(defaults?.off).toEqual({ propName: 'off', value: false })
    // A static `!off` would read `true` and win over the in-template
    // `on ?? !off` whatever `off` the caller passed.
    expect(defaults?.on).toEqual({ propName: 'on' })
  })
})

// TS twin of the Ruby/Python/PHP/Perl/Rust `derive*FromDefaults` runtime
// ports (#2524 SSR half). Matches `derive_vars_from_defaults`'s edge cases
// exactly — see that Ruby method's docstring
// (packages/adapter-erb/lib/barefoot_js.rb:337-360) for the reference
// semantics this mirrors.
describe('deriveStashFromDefaults', () => {
  test('aliased prop: resolves the CALLER-facing propName, not the local key', () => {
    // `{ n: count }` — extractSsrDefaults keys the entry by the LOCAL
    // binding (`count`) with `propName: 'n'`. The caller supplies `n`.
    const defaults: Record<string, SsrDefault> = {
      count: { propName: 'n', value: null },
    }
    expect(deriveStashFromDefaults(defaults, { n: 7 })).toEqual({ count: 7 })
  })

  test('un-aliased prop: propName equals the local key, resolves the same way', () => {
    const defaults: Record<string, SsrDefault> = {
      n: { propName: 'n', value: null },
    }
    expect(deriveStashFromDefaults(defaults, { n: 7 })).toEqual({ n: 7 })
  })

  test('caller omits the prop: falls back to the static default value', () => {
    const defaults: Record<string, SsrDefault> = {
      count: { propName: 'n', value: 3 },
    }
    expect(deriveStashFromDefaults(defaults, {})).toEqual({ count: 3 })
  })

  test('caller supplies null / undefined for the propName: falls back to the static value', () => {
    // Mirrors every runtime port's "present AND defined" check — an
    // explicit null/undefined caller value does not count as an override.
    const defaults: Record<string, SsrDefault> = {
      count: { propName: 'n', value: 3 },
    }
    expect(deriveStashFromDefaults(defaults, { n: null })).toEqual({ count: 3 })
    expect(deriveStashFromDefaults(defaults, { n: undefined })).toEqual({ count: 3 })
  })

  test('caller supplies a falsy-but-defined propName value: the caller value wins', () => {
    // `0` / `''` / `false` are legitimate override values, not "absent".
    const defaults: Record<string, SsrDefault> = {
      count: { propName: 'n', value: 99 },
    }
    expect(deriveStashFromDefaults(defaults, { n: 0 })).toEqual({ count: 0 })
  })

  test('self-derived signal collision (#2669): the caller-supplied prop now wins, and an absent prop falls back to null', () => {
    // End-to-end proof of the fix's effect at the `deriveStashFromDefaults`
    // layer: run the real `extractSsrDefaults` output for shape A through
    // the seeding function. Pre-fix, this entry was `{ value: 'Default' }`
    // (propName-less) so a caller's `label: 'Hello'` was IGNORED —
    // `deriveStashFromDefaults` had no `propName` to resolve against and
    // always used the static value. Post-fix the entry is a PROP entry, so
    // the caller's value wins, and an absent prop resolves to the RAW
    // fallback `null` (not the old evaluated `'Default'`) — the emitted
    // template's own `?? 'Default'` guard supplies the real default from
    // there.
    const metadata = metadataFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function C(props: { label?: string }) {
        const [label, setLabel] = createSignal(props.label ?? 'Default')
        return <span>{label()}</span>
      }
    `)
    const defaults = extractSsrDefaults(metadata)!

    // `setLabel` also gets a stash entry (#2924's SSR-half fix) — every
    // signal setter is seeded unconditionally, same as every getter.
    expect(deriveStashFromDefaults(defaults, { label: 'Hello' })).toEqual({ label: 'Hello', setLabel: null })
    expect(deriveStashFromDefaults(defaults, {})).toEqual({ label: null, setLabel: null })
  })

  test('propName-less entry (signal / memo local): always uses the static value', () => {
    // A caller cannot override an internal signal/memo by construction —
    // even a same-named caller prop must not leak in.
    const defaults: Record<string, SsrDefault> = {
      doubled: { value: 10 },
    }
    expect(deriveStashFromDefaults(defaults, { doubled: 999 })).toEqual({ doubled: 10 })
  })

  test('isRestProps entry: prefers the caller-assembled rest bag under its OWN key', () => {
    const defaults: Record<string, SsrDefault> = {
      rest: { isRestProps: true, value: {} },
    }
    expect(deriveStashFromDefaults(defaults, { rest: { href: '/x' } })).toEqual({
      rest: { href: '/x' },
    })
  })

  test('isRestProps entry: falls back to the static value (normally {}) when the caller supplied none', () => {
    const defaults: Record<string, SsrDefault> = {
      rest: { isRestProps: true, value: {} },
    }
    expect(deriveStashFromDefaults(defaults, {})).toEqual({ rest: {} })
  })

  test('isRestProps entry: an explicit `undefined` caller value still counts as supplied', () => {
    // Unlike the ordinary propName branch (nullish check), the isRestProps
    // branch tests presence via `in` — the rest bag is a caller-assembled
    // aggregate, not a single scalar with a meaningful "absent" state, so
    // an explicit `undefined` still wins over the static fallback instead
    // of falling through to it.
    const defaults: Record<string, SsrDefault> = {
      rest: { isRestProps: true, value: { fallback: true } },
    }
    const result = deriveStashFromDefaults(defaults, { rest: undefined })
    expect('rest' in result).toBe(true)
    expect(result.rest).toBeUndefined()
  })

  test('a bare (non-object) entry passes through as-is', () => {
    // Defensive parity with every runtime port's `ref($d) eq 'HASH'` /
    // `isinstance(d, dict)` guard — never emitted by `extractSsrDefaults`
    // itself, but a caller may hand this a manifest round-tripped through a
    // generic JSON domain.
    const defaults = { flag: true } as unknown as Record<string, SsrDefault>
    expect(deriveStashFromDefaults(defaults, {})).toEqual({ flag: true })
  })

  test('a literal null entry hits the same non-object passthrough guard', () => {
    // `d === null` is checked ALONGSIDE `typeof d !== 'object'` (not just
    // the latter) — `typeof null === 'object'` in JS, so without the
    // explicit `d === null` check a null entry would wrongly fall into the
    // object-shaped branches below and throw reading `d.isRestProps`.
    const defaults = { flag: null } as unknown as Record<string, SsrDefault>
    expect(deriveStashFromDefaults(defaults, {})).toEqual({ flag: null })
  })

  test('an entry without `value` (a prop with no default) seeds null, as `value: null` did (U1)', () => {
    const missing: Record<string, SsrDefault> = { n: { propName: 'n' }, rest: { isRestProps: true } }
    const explicit: Record<string, SsrDefault> = { n: { propName: 'n', value: null }, rest: { isRestProps: true, value: null } }
    for (const props of [{}, { n: null }, { n: 3 }, { rest: { a: 1 } }]) {
      expect(deriveStashFromDefaults(missing, props)).toEqual(deriveStashFromDefaults(explicit, props))
    }
    expect(deriveStashFromDefaults(missing, {})).toEqual({ n: null, rest: null })
  })

  test('seed data shaped like the sentinel stays data: `$`-prefixed keys get one more `$`', () => {
    const data = { payload: { $undef: true }, $$x: 1, list: [{ $undef: true }, undefined], gone: undefined }
    const encoded = encodeUndefinedMembers(data)
    expect(encoded).toEqual({
      payload: { $$undef: true },
      $$$x: 1,
      list: [{ $$undef: true }, { $undef: true }],
      gone: { $undef: true },
    })
    const decoded = decodeUndefinedMembers(JSON.parse(JSON.stringify(encoded))) as Record<string, unknown>
    expect(decoded).toEqual(data)
    expect('gone' in decoded).toBe(true)
    expect((decoded.list as unknown[])[1]).toBeUndefined()
    expect(decodeUndefinedMembers({ $undef: true })).toBeUndefined()
    expect(decodeUndefinedMembers({ $undef: false })).toEqual({ $undef: false })
  })

  test('the static fallback decodes the `$undef` sentinel to `undefined`, keeping the key', () => {
    const defaults: Record<string, SsrDefault> = { o: { value: { a: null, b: { $undef: true } } }, a: { value: [{ $undef: true }] } }
    const extra = deriveStashFromDefaults(defaults, {})
    expect(extra.a).toEqual([undefined])
    expect('b' in (extra.o as object)).toBe(true)
    expect((extra.o as { b: unknown }).b).toBeUndefined()
    expect(JSON.stringify(extra.o)).toBe('{"a":null}')
  })

  test('mixed defaults map resolves every entry kind independently', () => {
    const defaults: Record<string, SsrDefault> = {
      count: { propName: 'n', value: null },
      text: { propName: 'text', value: null },
      doubled: { value: 0 },
      rest: { isRestProps: true, value: {} },
    }
    expect(
      deriveStashFromDefaults(defaults, { n: 7, rest: { extra: 'x' } }),
    ).toEqual({
      count: 7,
      text: null,
      doubled: 0,
      rest: { extra: 'x' },
    })
  })
})

// A called function's returned expression is evaluated in the scope the
// function is declared in (#3721). Rendered by the conformance fixtures
// `module-function-reads-module-binding` and
// `signal-seed-uninlinable-local-function-hides-module-function`.
describe('extractSsrDefaults: local function calls resolve lexically', () => {
  const values = (source: string) =>
    Object.fromEntries(Object.entries(extractSsrDefaults(metadataFor(source)) ?? {}).map(([k, d]) => [k, 'value' in d ? d.value : undefined]))

  test("a module function reads the module's const beside a component const of the same name", () => {
    expect(values(`
      import { createSignal, createMemo } from '@barefootjs/client'
      const label = 'module'
      function value() { return label }
      function C() {
        const label = 'component'
        const [n] = createSignal(value())
        const m = createMemo(() => value() + label)
        return <p>{n()}{m()}</p>
      }
    `)).toMatchObject({ n: 'module', m: 'modulecomponent' })
  })

  test('a component function reads the component const, and a module const the component shadows is not its value', () => {
    expect(values(`
      import { createSignal } from '@barefootjs/client'
      const label = 'module'
      function C(props: { x?: string }) {
        const label = props.x
        function value() { return label }
        const [n] = createSignal(value())
        const [l] = createSignal(label)
        return <p>{n()}{l()}</p>
      }
    `)).toMatchObject({ n: null, l: null })
  })

  test('a component function a template cannot inline hides the module function of its name', () => {
    expect(values(`
      import { createSignal } from '@barefootjs/client'
      function value() { return 1 }
      function C() {
        function value() { const two = 2; return two }
        const [n] = createSignal(value())
        return <p>{n()}</p>
      }
    `)).toMatchObject({ n: null })
  })

  test('a const initializer and a wrapper calling an inlinable function evaluate', () => {
    expect(values(`
      import { createSignal } from '@barefootjs/client'
      function C() {
        function value() { return 1 }
        const wrap = () => value() + 1
        const initial = value()
        const [n] = createSignal(initial)
        const [w] = createSignal(wrap())
        return <p>{n()}{w()}</p>
      }
    `)).toMatchObject({ n: 1, w: 2 })
  })
})

describe('extractSsrDefaults: an object const holding a function member', () => {
  const values = (source: string) =>
    Object.fromEntries(Object.entries(extractSsrDefaults(metadataFor(source)) ?? {}).map(([k, d]) => [k, 'value' in d ? d.value : undefined]))

  const component = (members: string, read: string, scope: 'component' | 'module') => `
    import { createMemo } from '@barefootjs/client'
    ${scope === 'module' ? `const R = { k: 'v' }\nconst H = ${members}` : ''}
    function C() {
      ${scope === 'component' ? `const R = { k: 'v' }\n      const H = ${members}` : ''}
      const m = createMemo(() => ${read})
      return <p>{m()}</p>
    }
  `

  for (const scope of ['component', 'module'] as const) {
    for (const members of [
      "{ safe: 'ok', get: () => (R.toString ? 'y' : 'n') }",
      "{ safe: 'ok', get: function () { return R.toString ? 'y' : 'n' } }",
      "{ safe: 'ok', get() { return R.toString ? 'y' : 'n' } }",
    ]) {
      test(`${scope} scope: a plain key beside \`${members.slice(15, 30)}…\` reads its value`, () => {
        expect(values(component(members, 'H.safe', scope))).toEqual({ m: 'ok' })
      })

      test(`${scope} scope: the function member itself has no static value`, () => {
        expect(values(component(members, 'H.get', scope))).toEqual({ m: null })
        expect(values(component(members, "H['get']", scope))).toEqual({ m: null })
        expect(values(component(members, 'H.get()', scope))).toEqual({ m: null })
      })

      test(`${scope} scope: the object read whole is not a static value`, () => {
        expect(values(component(members, 'H', scope))).toEqual({ m: null })
      })
    }
  }

  describe('coercion of a value that holds a function stays unresolved without throwing', () => {
    const members = [
      "{ safe: 'ok', toString: () => 'custom' }",
      "{ safe: 'ok', valueOf: () => 1 }",
      "{ safe: 'ok', toString() { return 'custom' } }",
      "{ safe: 'ok', get: () => 'x' }",
      "{ safe: 'ok', toString: 'plain' }",
    ]
    const reads = [
      '`value:${H}`',
      "H + '!'",
      "'!' + H",
      'H - 1',
      'H == 1',
      'H != 1',
      '[H].join(",")',
      '[1, 2].join(H)',
      "({ a: 'x' })[H]",
    ]
    for (const scope of ['component', 'module'] as const) {
      for (const m of members) {
        for (const read of reads) {
          test(`${scope}: ${m.slice(15, 35)}… in ${read}`, () => {
            expect(values(component(m, read, scope))).toEqual({ m: null })
          })
        }
      }
    }

    test('compileJSX does not throw on a template literal over such an object', () => {
      const source = `
        'use client'
        import { createMemo } from '@barefootjs/client'
        export function C() {
          const H = { safe: 'ok', toString: () => 'custom' }
          const m = createMemo(() => \`value:\${H}\`)
          const n = createMemo(() => H + '!')
          return <p>{m()}{n()}</p>
        }
      `
      expect(() => compileJSX(source, 'C.tsx', { adapter: new TestAdapter() })).not.toThrow()
    })

    test('a plain object with no function still coerces as JS does', () => {
      expect(values(component("{ safe: 'ok' }", '`v:${H}`', 'component'))).toEqual({ m: 'v:[object Object]' })
    })
  })

  test('a function anywhere but an object member keeps the const out of the evaluation', () => {
    expect(values(`
      import { createMemo } from '@barefootjs/client'
      function C() {
        const H = true ? () => 'a' : 'b'
        const m = createMemo(() => H)
        return <p>{m()}</p>
      }
    `)).toEqual({ m: null })
  })
})

describe('strict seed parity with JavaScript', () => {
  const cases = [
    ['0.1 + 0.2', true],
    ['`x${1 < 2 ? null : 0}`', true], ['`x${void 0}`', true],
    ['`x${[null, 2]}${{}}`', true],
    ["`x${{ __proto__: { toString() { return 'custom' } } }}`", false],
    ["'x' + null", true], ["(void 0) + 'x'", true], ["'x' + true + 2", true],
    ["[null, void 0, 2].join('')", true], ['String(null)', false],
    ['(12).toString()', false], ["'x'.concat(null)", false],
    ["rows.map(() => { const _ = rows.pop(); return 'x' }).join('')", false],
    ["rows.map(() => rows.join('', rows.pop())).join('')", false],
    ["rows.map(() => rows.pop()).join('')", false],
    ["rows.map(() => rows[0]++).join('')", false],
    ["rows.map(() => rows[0] = 3).join('')", false],
    ["rows.map(() => { const n = 2; return n }).join('')", true],
  ] as const
  test.each(cases)('%s', (expression, resolved) => {
    const body = 'const rows = [1, 2]; return ' + expression
    const metadata = metadataFor(`
      import { createMemo } from '@barefootjs/client'
      function C() { const v = createMemo(() => { ${body} }); return <p>{v()}</p> }
    `)
    const actual = evaluateSeeds(metadata, { strict: true }).memos.get('v')
    const expected = new Function(body)()
    if (resolved) expect(actual).not.toBe(UNRESOLVED)
    else expect(actual).toBe(UNRESOLVED)
    if (actual !== UNRESOLVED) expect(JSON.parse(JSON.stringify(actual))).toEqual(expected)
  })

  test('map does not fold a declaration that must dispose a resource', () => {
    const metadata = metadataFor(`import { createMemo } from '@barefootjs/client'
      function C() {
        const v = createMemo(() => [1].map(() => { using resource = {}; return 'x' }).join(''))
        return <p>{v()}</p>
      }`)
    expect(evaluateSeeds(metadata, { strict: true }).memos.get('v')).toBe(UNRESOLVED)
  })

  test('lenient template spans keep empty nullish text', () => {
    const metadata = metadataFor(`import { createMemo } from '@barefootjs/client'
      function C() { const v = createMemo(() => \`x\${1 < 2 ? null : 0}\${void 0}\`); return <p>{v()}</p> }`)
    expect(evaluateSeeds(metadata).memos.get('v')).toBe('x')
  })

  test('a module binding of Math shadows the builtin in both scopes', () => {
    const metadata = metadataFor(`
      import { createMemo } from '@barefootjs/client'
      const Math = { round: () => 99 }
      const base = Math.round(2.5)
      function C() {
        const v = createMemo(() => base)
        const w = createMemo(() => Math.round(2.5))
        return <p>{v()}{w()}</p>
      }
    `)
    const { memos } = evaluateSeeds(metadata, { strict: true })
    expect(memos.get('v')).toBe(UNRESOLVED)
    expect(memos.get('w')).toBe(UNRESOLVED)
  })

  test('module Math uses its declaration scope', () => {
    const metadata = metadataFor(`
      import { createMemo } from '@barefootjs/client'
      const base = Math.round(2.5)
      function C() {
        const Math = { round: () => 99 }
        const v = createMemo(() => base)
        const w = createMemo(() => Math.round(2.5))
        return <p>{v()}{w()}</p>
      }
    `)
    const { memos } = evaluateSeeds(metadata, { strict: true })
    expect(memos.get('v')).toBe(3)
    expect(memos.get('w')).toBe(UNRESOLVED)
  })
})
