/**
 * ErbAdapter — Conformance Tests
 *
 * Runs the shared adapter conformance corpus (JSX fixtures, template
 * primitives, marker conformance) against the ERB (Embedded Ruby)
 * adapter, rendering each fixture end-to-end through real Ruby stdlib
 * `erb` + `BarefootJS::Backend::Erb` via `renderErbComponent`.
 *
 * The ERB adapter was ported from the Mojolicious adapter (EP → ERB is a
 * 1:1 embedded-language mapping — see `packages/adapter-erb/src/adapter/
 * erb-adapter.ts`'s file docstring), so the skip / diagnostic sets below
 * start from mojo's and diverge only where the engine genuinely differs.
 * Every divergence carries a one-line rationale.
 *
 * Unlike Kolon (Text::Xslate), Ruby is a full general-purpose language:
 * component-invocation Hash literals support a real double-splat
 * (`**hash`), the direct analog of Perl's `%{$props}` flatten. So the
 * `button` / `kbd` shapes that Xslate refuses (BF101 — Kolon has no
 * "splat a runtime hash into named call args" form) LOWER cleanly on
 * ERB, matching mojo rather than xslate.
 */

import { describe, test, expect } from 'bun:test'
import { runAdapterConformanceTests, findLimitation } from '@barefootjs/adapter-tests'
import { ErbAdapter } from '../adapter'
import { renderErbComponent, renderErbIslands, ErbNotAvailableError } from '../test-render'
import { compileJSX, type ComponentIR } from '@barefootjs/jsx'
import { conformancePins } from '../conformance-pins'
import { renderDivergences, dataPointDivergences } from '../render-divergences'
import { escapeRubyDoubleQuoted, rubySymbolKey } from '../adapter/lib/ruby-naming'

runAdapterConformanceTests({
  name: 'erb',
  factory: () => new ErbAdapter(),
  render: renderErbComponent,
  renderIslands: renderErbIslands,
  // Priority-12 edge-case sweep (炙り出し, #2168): render-level
  // divergences are declared in `../render-divergences` (exported from the
  // package index and published to `ui/compat.lock.json` / the docs
  // compatibility-matrix page by `packages/compat`). Deriving the skip
  // list from that object keeps the public declaration and these test
  // skips from drifting; each entry's rationale lives there.
  skipJsx: Object.keys(renderDivergences),
  // No JSX-render skips: every shared conformance fixture — including
  // the composed `site/ui` demo corpus (#1467 / #1897) — renders to
  // Hono parity on real Ruby `erb`. `data-table` came off via the
  // body-children `inLoop` reset (#1896): the loop-item component
  // (TableRow) still gets `ComponentName_<random>` scope IDs, but its
  // body children (TableCell) now receive `_bf_slot` for deterministic
  // parent-scope-derived IDs matching Hono.
  // Per-fixture build-time contracts for shapes the ERB adapter
  // intentionally refuses to lower. Lives in `../conformance-pins` —
  // mirrors mojo's set (the lowering gates — `isLowerableLoopDestructure`,
  // `collectImportedLoopChildComponentErrors`, `refuseUnsupportedAttr
  // Expression`, the #2038 nested-higher-order-callback gate — are shared
  // code in `@barefootjs/jsx` that every EP/ERB-family adapter reuses
  // verbatim).
  expectedDiagnostics: conformancePins,
  // Template-primitive registry: `USER_IMPORT_VIA_CONST` and
  // `NO_DOUBLE_REWRITE_OF_PROPS_OBJECT` now pass (#2069) — a bespoke user
  // import can never be added to the string-keyed registry, but the
  // shared `RelocateEnv.loweringMatchers` acceptance path recognises it
  // via a `LoweringPlugin` the case setup registers around the compile
  // (see `packages/adapter-tests/src/cases/template-primitives.ts`). No
  // skips left, so `skipTemplatePrimitives` is omitted entirely.
  skipMarkerConformance: new Set([
    // Same as Hono / Mojo / Xslate: `/* @client */` markers on TodoApp's
    // keyed `.map` intentionally elide a slot id from the SSR template
    // that the IR still declares (s6). See hono-adapter.test for the
    // contract.
    'todo-app',
    // #1467 Phase 2e: same `/* @client */` keyed-map elision (data-table).
    'data-table',
  ]),
  skipDataPoints: new Set(Object.keys(dataPointDivergences)),
  onRenderError: (err, id) => {
    if (err instanceof ErbNotAvailableError) {
      console.log(`Skipping [${id}]: ${err.message}`)
      return true
    }
    return false
  },
})

// =============================================================================
// Helpers
// =============================================================================

function compileToIR(source: string): ComponentIR {
  const result = compileJSX(source.trimStart(), 'test.tsx', {
    adapter: new ErbAdapter(),
    outputIR: true,
  })
  const irFile = result.files.find(f => f.type === 'ir')
  if (!irFile) throw new Error('No IR output')
  return JSON.parse(irFile.content) as ComponentIR
}

function compileAndGenerate(source: string) {
  return new ErbAdapter().generate(compileToIR(source))
}

// =============================================================================
// ERB-Specific Tests
// =============================================================================

describe('ErbAdapter - SSR context propagation (#1297)', () => {
  test('provider brackets children with provide_context / revoke_context', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createContext, useContext } from '@barefootjs/client'
const ThemeContext = createContext('light')
export function ThemeRoot() {
  return <div><ThemeContext.Provider value="dark"><ThemeLabel /></ThemeContext.Provider></div>
}
function ThemeLabel() { const theme = useContext(ThemeContext); return <span>{theme}</span> }
`)
    expect(template).toContain("bf.provide_context('ThemeContext', 'dark')")
    expect(template).toContain("bf.revoke_context('ThemeContext')")
    expect(template.indexOf('provide_context')).toBeLessThan(template.indexOf('render_child'))
    expect(template.indexOf('render_child')).toBeLessThan(template.indexOf('revoke_context'))
  })

  test('consumer seeds its local from use_context with the createContext default', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createContext, useContext } from '@barefootjs/client'
const ThemeContext = createContext('light')
export function ThemeLabel() { const theme = useContext(ThemeContext); return <span>{theme}</span> }
`)
    expect(template).toContain("v[:theme] = bf.use_context('ThemeContext', 'light')")
  })
})

describe('ErbAdapter - fragment-root scope comment end marker (#2289)', () => {
  // A fragment-rooted component (multiple top-level nodes) uses a
  // comment-based scope marker instead of a real DOM element, so it needs a
  // paired end marker after the last top-level node -- otherwise
  // client-side queries from this scope leak onto later siblings owned by
  // the parent. See `scope_comment_end` in `lib/barefoot_js.rb`.
  test('template emits both bf.scope_comment and bf.scope_comment_end, in order', () => {
    const { template } = compileAndGenerate(`
'use client'
export function Wrapper({ children }: { children?: any }) {
  return (
    <>
      <div>Header</div>
      {children}
    </>
  )
}
`)
    expect(template).toContain('<%= bf.scope_comment %>')
    expect(template).toContain('<%= bf.scope_comment_end %>')
    expect(template.indexOf('<%= bf.scope_comment %>')).toBeLessThan(
      template.indexOf('<%= bf.scope_comment_end %>'),
    )
  })

  // Renders through real Ruby (`bf.scope_comment` / `bf.scope_comment_end`
  // both read `_scope_id` at render time) to confirm the two markers carry
  // the SAME scope id -- a template-level check can only see that both
  // calls are present, not that they agree at render time.
  test('rendered HTML pairs bf-scope and bf-/scope with the same scope id', async () => {
    let html: string
    try {
      html = await renderErbComponent({
        source: `
export function Wrapper({ children }: { children?: any }) {
  return (
    <>
      <div>Header</div>
      {children}
    </>
  )
}
`,
        adapter: new ErbAdapter(),
      })
    } catch (err) {
      if (err instanceof ErbNotAvailableError) {
        console.log(`Skipping [scope-comment-end]: ${err.message}`)
        return
      }
      throw err
    }
    const begin = html.match(/<!--bf-scope:([^|]*?)(?:\||-->)/)
    const end = html.match(/<!--bf-\/scope:([^>]*)-->/)
    expect(begin).not.toBeNull()
    expect(end).not.toBeNull()
    expect(end![1]).toBe(begin![1])
    expect(html.indexOf(begin![0])).toBeLessThan(html.indexOf(end![0]))
  })
})

describe('ErbAdapter - prop-derived memo SSR seeding (#1297)', () => {
  test('seeds a prop-derived memo from the prop var', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createMemo } from '@barefootjs/client'
export function Child(props: { value: number }) {
  const displayValue = createMemo(() => props.value * 10)
  return <span>{displayValue()}</span>
}
`)
    expect(template).toMatch(/v\[:displayValue\]\s*=\s*\(v\[:value\]\s*\*\s*10\)/)
  })

  test('seeds a memo over a destructured prop', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createMemo } from '@barefootjs/client'
export function Child({ value }: { value: number }) {
  const displayValue = createMemo(() => value * 10)
  return <span>{displayValue()}</span>
}
`)
    expect(template).toMatch(/v\[:displayValue\]\s*=\s*\(v\[:value\]\s*\*\s*10\)/)
  })
})

describe('ErbAdapter - #2075 searchParams()-derived memo seeding', () => {
  // A memo derived from the createSearchParams() env signal must seed
  // in-template from the canonical per-request `v[:search_params]` reader —
  // including under a local alias (`const [sp] = …`), which the expression
  // lowering canonicalises.
  test('seeds an aliased scalar derived memo from the canonical reader', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function SortStatus() {
  const [sp] = createSearchParams()
  const sort = createMemo(() => sp().get('sort') ?? 'date')
  return <p>sort: {sort()}</p>
}
`)
    expect(template).toContain(
      "v[:sort] = (bf.keep_nonnil(v[:search_params].get('sort')) || ['date'])[0]",
    )
  })

  // A list-filter memo chained off the derived memo seeds too: the block
  // param (`p`) is a lowering-internal binding, not an out-of-scope
  // template var (the pre-#2075 availability check rejected them and the
  // list rendered empty at SSR).
  test('seeds a filter memo chained off the derived memo', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function TaggedList(props: { items: { title: string; tags: string[] }[] }) {
  const [searchParams] = createSearchParams()
  const tag = createMemo(() => searchParams().get('tag') ?? '')
  const visible = createMemo(() => props.items.filter((p) => !tag() || p.tags.includes(tag())))
  return <ul>{visible().map((p) => <li key={p.title}>{p.title}</li>)}</ul>
}
`)
    expect(template).toContain(
      "v[:tag] = (bf.keep_nonnil(v[:search_params].get('tag')) || [''])[0]",
    )
    expect(template).toMatch(/v\[:visible\] = v\[:items\]\.select \{ \|p\|/)
  })

  // The seed-scope guard used to scan the LOWERED Ruby string, allowing
  // every arrow-callback param tree-wide. That let an outer, unbound `p`
  // (shadowed only inside the callback) slip past the guard as if it were
  // the callback's own bound `p` — emitting a bogus seed line that would
  // read an un-seeded key. The guard now walks the parsed SOURCE tree with
  // proper lexical scoping (`freeIdentifiers`), so this shape seeds nothing
  // and falls back to the nil/ssr-defaults path.
  test('an outer unbound `p` shadowed only inside the callback does not seed', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createMemo } from '@barefootjs/client'
export function C(props: { items: { ok: boolean }[] }) {
  const visible = createMemo(() => props.items.filter((p) => p.ok) && p)
  return <div>{String(visible())}</div>
}
`)
    expect(template).not.toMatch(/v\[:visible\] =/)
  })

  // An out-of-scope bare `_` reference (not a lowering-internal loop-index
  // binding) must not seed either — the old unconditional allow-list masked
  // this.
  test('an out-of-scope bare `_` reference does not seed', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createMemo } from '@barefootjs/client'
export function C(props: { count: number }) {
  const doubled = createMemo(() => props.count * 2 + _)
  return <div>{doubled()}</div>
}
`)
    expect(template).not.toMatch(/v\[:doubled\] =/)
  })
})

describe('ErbAdapter - prop-derived signal SSR seeding + data-key (#1297, toggle-shared)', () => {
  test('seeds a prop-derived (different-name) signal from the prop var', () => {
    const { template } = compileAndGenerate(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Item(props: { defaultOn?: boolean }) {
  const [on, setOn] = createSignal(props.defaultOn ?? false)
  return <button>{on() ? 'ON' : 'OFF'}</button>
}
`)
    expect(template).toMatch(/v\[:on\]\s*=\s*\(bf\.keep_nonnil\(v\[:defaultOn\]\)/)
  })

  test('emits data_key_attr on the component root', () => {
    const { template } = compileAndGenerate(`
export function Item() { return <div class="x">hi</div> }
`)
    expect(template).toContain('bf.data_key_attr')
  })

  test('emits data_key_attr on each branch root of an if-statement root', () => {
    const { template } = compileAndGenerate(`
export function Item({ on }: { on?: boolean }) {
  if (on) return <div class="a">A</div>
  return <div class="b">B</div>
}
`)
    const count = (template.match(/bf\.data_key_attr/g) ?? []).length
    expect(count).toBe(2)
  })
})

describe('ErbAdapter - #1966 @client defers attribute bindings', () => {
  function compileAttr(attrExpr: string) {
    const adapter = new ErbAdapter()
    const ir = compileToIR(`
"use client"
import { createSignal } from "@barefootjs/client"
export function C() {
  const [sel] = createSignal(0)
  const pred = (n: number) => sel() === n
  return <div data-x={${attrExpr}}>hi</div>
}
`)
    const template = adapter.generate(ir).template ?? ''
    const errors = (adapter as unknown as { errors: { code: string }[] }).errors ?? []
    return { errors, template }
  }

  test('bare emits data-x; @client omits it from SSR', () => {
    expect(compileAttr('pred(1)').template).toContain('data-x')
    const deferred = compileAttr('/* @client */ pred(1)')
    expect(deferred.errors).toEqual([])
    expect(deferred.template).not.toContain('data-x')
  })
})

describe('ErbAdapter - component-prop spread via Ruby **hash (button/kbd shape)', () => {
  // The direct engine-divergence case from xslate: a `{...props}` spread
  // into a CHILD component's invocation Hash lowers to Ruby's native
  // double-splat, unlike Kolon (no such call-arg splat form).
  test('spreads a rest-props bag into a child component call via **hash', () => {
    const { template } = compileAndGenerate(`
'use client'
import { Leaf } from './leaf'
function Slot({ ...rest }: { [key: string]: unknown }) {
  return <Leaf {...rest} />
}
export { Slot }
`)
    expect(template).toMatch(/\*\*v\[:rest\]/)
  })
})

describe('ErbAdapter - filter().map() predicate matches the FILTER param, not the loop param (#2245)', () => {
  // `todos.filter(t => t.done).map(todo => ...)`: the predicate's own `t`
  // used to be matched against the LOOP's (map's) param `todo` inside
  // `ErbFilterEmitter.identifier()`, so every reference to `t` inside the
  // predicate fell to the `v[:t]` vars-Hash fallback instead of resolving
  // to the loop-bound `todo` local — `v[:t]` is never seeded, and real
  // Ruby raises `NoMethodError: undefined method '[]' for nil` on
  // `v[:t][:done]` at render time (masked in the shipped `todo-app-ssr`
  // corpus by its `'all'`-default filter short-circuiting the buggy
  // branch away — see `filter-wrapper-props-reachable`'s docstring).
  const DIFFERENTLY_NAMED_SOURCE = `
'use client'
import { createSignal } from '@barefootjs/client'

type Todo = { id: number; text: string; done: boolean }

export function TodoList(props: { initialTodos?: Todo[] }) {
  const [todos] = createSignal<Todo[]>(props.initialTodos ?? [])
  return (
    <ul>
      {todos().filter(t => !t.done).map(todo => (
        <li key={todo.id}>{todo.text}</li>
      ))}
    </ul>
  )
}
`

  function compileToIR(source: string): ComponentIR {
    const result = compileJSX(source.trimStart(), 'test.tsx', {
      adapter: new ErbAdapter(),
      outputIR: true,
    })
    const irFile = result.files.find(f => f.type === 'ir')
    if (!irFile) throw new Error('No IR output')
    return JSON.parse(irFile.content) as ComponentIR
  }

  test('predicate reference lowers through the loop-bound local, never the filter-param vars-Hash fallback', () => {
    const ir = compileToIR(DIFFERENTLY_NAMED_SOURCE)
    const { template } = new ErbAdapter().generate(ir)
    // The loop-gating `<if>` must reference the loop's actual bound Ruby
    // local (`todo`, from the MAP callback's param), read through `bf.get`:
    // the filter param's row type is not proven there, so a missing field
    // reads as `undefined` (#3848 U4)...
    expect(template).toContain('bf.get(todo, :done)')
    // ...never the filter callback's own param name resolved as an
    // (unseeded) vars-Hash key — the literal pre-fix bug.
    expect(template).not.toContain('v[:t]')
  })

  test('same-named filter/map params render byte-identically to the pre-#2245 form (regression pin)', () => {
    const sameNamedSource = DIFFERENTLY_NAMED_SOURCE.replace(
      'filter(t => !t.done)',
      'filter(todo => !todo.done)',
    )
    const ir = compileToIR(sameNamedSource)
    const { template } = new ErbAdapter().generate(ir)
    expect(template).toContain('<%- if bf.truthy?(!bf.truthy?(bf.get(todo, :done))) -%>')
  })

  test('real Ruby render: reachable predicate on differently-named params renders correctly (pre-fix NoMethodError pin)', async () => {
    // `filter` defaults to `'active'` (never `'all'`) so the predicate
    // branch referencing `t.done` is actually REACHABLE at render time —
    // an `'all'`-style short-circuiting default is exactly what hid this
    // bug in the shipped `todo-app-ssr` fixture. Block-body predicate
    // (folded to one expression by #2040's `foldBlockToExpr` +
    // `predicateTernaryToLogical`) matches the real `TodoAppSSR.tsx` shape.
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'

type Todo = { id: number; text: string; done: boolean }
type Filter = 'all' | 'active'

export function TodoList(props: { initialTodos?: Todo[] }) {
  const [todos] = createSignal<Todo[]>(props.initialTodos ?? [])
  const [filter] = createSignal<Filter>('active')
  return (
    <ul>
      {todos().filter(t => {
        const f = filter()
        if (f === 'active') return !t.done
        return true
      }).map(todo => (
        <li key={todo.id}>{todo.text}</li>
      ))}
    </ul>
  )
}
`
    let html: string
    try {
      html = await renderErbComponent({
        source: source.trimStart(),
        adapter: new ErbAdapter(),
        props: {
          initialTodos: [
            { id: 1, text: 'Eat breakfast', done: true },
            { id: 2, text: 'Write tests', done: false },
          ],
        },
      })
    } catch (err) {
      if (err instanceof ErbNotAvailableError) {
        console.log('Skipping #2245 filter-param e2e: ruby/erb not available')
        return
      }
      throw err
    }
    // Pre-fix: real Ruby raises `NoMethodError: undefined method '[]' for
    // nil` evaluating `v[:t][:done]` — `renderErbComponent` surfaces that
    // as a thrown "ruby render failed" error, so a `NoMethodError` string
    // anywhere in a caught error would fail this test outright rather than
    // reaching these assertions. Post-fix: only the not-done todo (id 2)
    // survives the 'active' filter. The bf-p hydration payload legitimately
    // carries the full unfiltered `initialTodos` (both quote styles,
    // mirroring `normalizeHTML`), so the assertions target the rendered
    // list only.
    const rendered = html.replace(/\s*bf-p=(?:"[^"]*"|'[^']*')/g, '')
    expect(rendered).not.toContain('Eat breakfast')
    expect(rendered).toContain('Write tests')
    expect(rendered).toContain('data-key="2"')
    expect(rendered).not.toContain('data-key="1"')
  })
})

describe('ErbAdapter - named-slot capture identifier safety (#2168 jsx-element-prop)', () => {
  // A JSX-valued prop under a hyphenated name (`data-slot`, a valid JSX
  // attribute name) must not leak into the buffer-slice capture's local
  // variables — Ruby local variable names can't contain `-`. The capture
  // suffix is purely counter-based (never derived from the prop name); the
  // hash KEY passed to `render_child` still carries the real name, quoted
  // via `rubySymbolKey`.
  test('a hyphenated prop name does not appear in the capture variables', () => {
    const { template } = compileAndGenerate(`
function Card(props) { return null }
export function Parent() {
  return <Card data-slot={<strong>Title</strong>}>text</Card>
}
`)
    expect(template).toContain('__bf_len_0 = _erbout.length')
    expect(template).toContain('__bf_prop_0 = bf.backend.mark_raw(__bf_praw_0)')
    expect(template).toContain('"data-slot": __bf_prop_0')
    expect(template).not.toContain('bf_prop_data')
  })
})

describe('ErbAdapter - scriptAssets (Vite late-binding, PR1)', () => {
  const CLIENT_COMPONENT = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Counter() {
  const [count, setCount] = createSignal(0)
  return <button onClick={() => setCount(count() + 1)}>{count()}</button>
}
`

  test('emits one register_script per URL, in order, when scriptAssets is set', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js', '/assets/counter-def456.js'],
    })
    const runtimeIdx = template.indexOf("bf.register_script('/assets/runtime-abc123.js')")
    const compIdx = template.indexOf("bf.register_script('/assets/counter-def456.js')")
    expect(runtimeIdx).toBeGreaterThanOrEqual(0)
    expect(compIdx).toBeGreaterThanOrEqual(0)
    expect(runtimeIdx).toBeLessThan(compIdx)
    // Legacy computed paths must not leak in.
    expect(template).not.toContain('/static/components/barefoot.js')
    expect(template).not.toContain('Counter.client.js')
  })

  test('emits a single registration for a single-element scriptAssets array', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, {
      scriptAssets: ['/assets/only-one.js'],
    })
    expect(template).toContain("bf.register_script('/assets/only-one.js')")
    expect(template.match(/register_script/g)?.length).toBe(1)
  })

  test('an empty scriptAssets array emits no script registrations', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, { scriptAssets: [] })
    expect(template).not.toContain('register_script')
  })

  test('skipScriptRegistration still wins when scriptAssets is also set', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, {
      skipScriptRegistration: true,
      scriptAssets: ['/assets/should-not-appear.js'],
    })
    expect(template).not.toContain('register_script')
  })

  test('absent scriptAssets falls back to adapter-computed script paths', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const computed = new ErbAdapter().generate(ir).template
    const explicitUndefined = new ErbAdapter().generate(ir, { scriptAssets: undefined }).template
    expect(computed).toContain("bf.register_script('/static/components/barefoot.js')")
    expect(computed).toContain("bf.register_script('/static/components/Counter.client.js')")
    expect(explicitUndefined).toBe(computed)
  })
})

describe('ErbAdapter - preloadAssets', () => {
  const CLIENT_COMPONENT = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Counter() {
  const [count, setCount] = createSignal(0)
  return <button onClick={() => setCount(count() + 1)}>{count()}</button>
}
`

  test('non-empty preloadAssets + non-empty scriptAssets: preload registrations emitted, in order, before script registrations', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js', '/assets/counter-def456.js'],
      preloadAssets: ['/assets/index-pre1.js', '/assets/shared-pre2.js'],
    })
    const pre1Idx = template.indexOf("<%- bf.register_preload('/assets/index-pre1.js') -%>")
    const pre2Idx = template.indexOf("<%- bf.register_preload('/assets/shared-pre2.js') -%>")
    const script1Idx = template.indexOf("<%- bf.register_script('/assets/runtime-abc123.js') -%>")
    const script2Idx = template.indexOf("<%- bf.register_script('/assets/counter-def456.js') -%>")
    expect(pre1Idx).toBeGreaterThanOrEqual(0)
    expect(pre2Idx).toBeGreaterThan(pre1Idx)
    expect(script1Idx).toBeGreaterThan(pre2Idx)
    expect(script2Idx).toBeGreaterThan(script1Idx)
  })

  test('preloadAssets: [] emits no preload registration', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js'],
      preloadAssets: [],
    })
    expect(template).not.toContain('register_preload')
    expect(template).toContain("<%- bf.register_script('/assets/runtime-abc123.js') -%>")
  })

  test('preloadAssets: undefined emits no preload registration', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js'],
      preloadAssets: undefined,
    })
    expect(template).not.toContain('register_preload')
    expect(template).toContain("<%- bf.register_script('/assets/runtime-abc123.js') -%>")
  })

  test('preloadAssets non-empty but scriptAssets: [] emits no preload registration (preloads are only meaningful alongside a real script)', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, {
      scriptAssets: [],
      preloadAssets: ['/assets/index-pre1.js'],
    })
    expect(template).not.toContain('register_preload')
    expect(template).not.toContain('register_script')
  })

  test('skipScriptRegistration: true suppresses both preloads and scripts', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, {
      skipScriptRegistration: true,
      scriptAssets: ['/assets/runtime-abc123.js'],
      preloadAssets: ['/assets/index-pre1.js'],
    })
    expect(template).not.toContain('register_preload')
    expect(template).not.toContain('register_script')
  })

  // Regression guard: a previous attempt emitted a literal
  // `<link rel="modulepreload">` tag directly into the component template,
  // which injected a rendered DOM node before the component's root and
  // broke hydration across all eight integrations (blade, erb,
  // go-template, jinja, mojolicious, rust, twig, xslate). Preload hints
  // must ONLY ever be emitted as no-output register statements (here,
  // `<%- bf.register_preload(...) -%>`) that the adapter's runtime later
  // renders itself — never as literal markup baked into the template.
  test('never emits a literal <link tag into the template', () => {
    const ir = compileToIR(CLIENT_COMPONENT)
    const { template } = new ErbAdapter().generate(ir, {
      scriptAssets: ['/assets/runtime-abc123.js'],
      preloadAssets: ['/assets/index-pre1.js'],
    })
    expect(template).not.toContain('<link')
  })
})

// A backslash ahead of a quote must be escaped first, or the doubled
// quote-escape eats the closing quote instead of round-tripping the
// original bytes (PR #2698 review).
describe('ErbAdapter - Ruby double-quote escaping order (#2698 review)', () => {
  test('escapeRubyDoubleQuoted doubles a backslash before escaping a quote', () => {
    expect(escapeRubyDoubleQuoted('a\\"b')).toBe('a\\\\\\"b')
  })

  test('rubySymbolKey applies the same backslash-first rule to a non-identifier key', () => {
    expect(rubySymbolKey('a\\"b')).toBe('"a\\\\\\"b":')
  })
})

// #2894 — investigated as the ERB sibling of #2883 (Mojolicious) and
// go-template's own fix in this same PR: `collectStringValueNames`'s
// string-typed-name witness has the identical missing-alias gap for a
// bare-props-form BODY-destructured, RENAMED prop (`const { fallbackKey:
// skipKey } = props`, the #2788 alias family) used as an index-access key.
// Unlike Mojolicious/go-template, this is NOT a live bug on ERB: since
// #2491, `emitIndexAccessRuby` (`adapter/expr/operand.ts`) ignores its
// `isStringName` parameter entirely and always lowers `obj[index]` to the
// runtime's polymorphic `bf.get(obj, index)` helper (Hash-key-or-Symbol-or-
// String-or-Array, tried in that order) rather than choosing a lowering at
// compile time — so the missing witness never reaches a decision point.
// This test pins that a renamed alias used as an index key resolves
// correctly end-to-end regardless, as evidence for that closed-out finding
// (no code change needed here; see the #2894 PR/issue for the full trail).
describe('ErbAdapter - #2894 index access by a renamed body-destructured prop already works via bf.get', () => {
  test('renders the correct value: bf.get resolves the key regardless of collectStringValueNames', async () => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'

export function IndexAccessRenamedProp(props: { fallbackKey: string }) {
  const { fallbackKey: skipKey } = props
  const [labels] = createSignal<Record<string, string>>({ a: 'Apple', b: 'Banana' })
  return <div>{labels()[skipKey]}</div>
}
`
    let html: string
    try {
      html = await renderErbComponent({
        source,
        adapter: new ErbAdapter(),
        props: { fallbackKey: 'b' },
      })
    } catch (err) {
      if (err instanceof ErbNotAvailableError) return // Ruby toolchain not installed on this host
      throw err
    }
    expect(html).toContain('Banana')
  })

  test('the emitted template routes through bf.get, not a compile-time Hash/Array branch', () => {
    const ir = compileToIR(`
'use client'
import { createSignal } from '@barefootjs/client'

export function IndexAccessRenamedProp(props: { fallbackKey: string }) {
  const { fallbackKey: skipKey } = props
  const [labels] = createSignal<Record<string, string>>({ a: 'Apple', b: 'Banana' })
  return <div>{labels()[skipKey]}</div>
}
`)
    const { template } = new ErbAdapter().generate(ir)
    // The renamed binding reads as the prop it renames (#3494).
    expect(template).toContain('bf.get(v[:labels], v[:fallbackKey])')
  })
})

describe('dataPointDivergences', () => {
  for (const [point, { limitation }] of Object.entries(dataPointDivergences)) {
    test(`[${point}] cites an existing limitation`, () => {
      expect(
        findLimitation(limitation),
        `'${point}' cites limitation '${limitation}', which is not in the registry: ` +
          'if it graduated, the data point renders like Hono now, so delete this skip too',
      ).toBeDefined()
    })
  }
})

// ERB splits the template on `%>` before Ruby sees it, so a string literal
// holding `%>` is spelled double-quoted with `%` hex-escaped; one without
// keeps its single-quoted spelling.
describe('ErbAdapter - string literal spelling a tag delimiter', () => {
  test('a literal holding %> does not end the enclosing tag', () => {
    const { template } = compileAndGenerate(`
function Widget(props: { a: string; show: boolean }) {
  return <div>
    <span>{props.show ? 'a %> "#{b}" \\\\' : '<% c'}</span>
    <span>{\`\${props.a} %%> d\`}</span>
  </div>
}
`)
    expect(template).toContain(`"a \\x25> \\"\\#{b}\\" \\\\"`)
    expect(template).toContain("'<% c'")
    expect(template).toContain('" \\x25\\x25> d"')
  })
})

// A `+` the shared layer classifies as string concatenation: Ruby's `+`
// raises on a String plus a number, so the operand that is not typed as a
// string goes through `bf.to_string`, in both orders. A loop row or filter
// param named like a string prop is typed as the param (a number here).
describe('ErbAdapter - string concatenation operand', () => {
  test('a number operand of `+` concatenation goes through bf.to_string', () => {
    const { template } = compileAndGenerate(`
function Widget(props: { label: string; n: number; nums: number[] }) {
  return <div>
    <span>{'r=' + props.n}</span>
    <span>{props.n + '=r'}</span>
    <ol>{props.nums.map(label => <li key={label}>{label + props.label}</li>)}</ol>
    <ul>{props.nums.filter(label => label + 'x' !== '0x').map(v => <li key={v}>{v}</li>)}</ul>
  </div>
}
`)
    expect(template).toContain("('r=' + bf.to_string(v[:n]))")
    expect(template).toContain("(bf.to_string(v[:n]) + '=r')")
    expect(template).toContain('(bf.to_string(label) + v[:label])')
    expect(template).toContain("(bf.to_string(v_) + 'x')")
    expect(template).not.toContain("bf.to_string('r=')")
  })

  test('a nested callback param named like a string prop is typed as the param', () => {
    const { template } = compileAndGenerate(`
function Widget(props: { label: string; rows: { tags: number[] }[] }) {
  return <p>{props.rows.filter(r => r.tags.some(label => 'x' + label === 'x2')).length}</p>
}
`)
    expect(template).toContain("('x' + bf.to_string(label))")
  })
})

describe('ErbAdapter - JS undefined apart from null (spec/js-undefined-value.md, U4)', () => {
  test('a nil test spells the runtime’s strict and loose tests, never the host nil test', () => {
    const { template } = compileAndGenerate(`
export function C(props: { v?: string | null }) {
  return <p data-a={String(props.v === null)} data-b={String(props.v !== undefined)} data-c={String(props.v == null)}>x</p>
}
`)
    expect(template).toContain('bf.is_null(v[:v])')
    expect(template).toContain('!bf.is_undefined(v[:v])')
    expect(template).toContain('bf.is_nullish(v[:v])')
    expect(template).not.toContain('== nil')
  })

  test('`undefined`, an omitted slice end and a `?.` over a nullish receiver are the runtime’s undefined', () => {
    const { template } = compileAndGenerate(`
export function C(props: { items?: string[]; s: string; user?: { name: string } }) {
  return <p data-u={JSON.stringify([undefined, null])} data-s={props.s.slice(1)} data-l={props.items?.length} data-n={props.user?.name}>x</p>
}
`)
    expect(template).toContain('bf.json([bf.undefined, nil])')
    expect(template).toContain('bf.slice(v[:s], 1, bf.undefined)')
    expect(template).toContain('(bf.is_nullish(v[:items]) ? bf.undefined : bf.length(v[:items]))')
    expect(template).toContain('bf.get_opt(v[:user], :name)')
    expect(template).not.toContain('&.')
  })

  test('a field read reads natively only when the type proves it present', () => {
    const { template } = compileAndGenerate(`
type Row = { id: number; note?: string }
export function C(props: { rows: Row[]; o: { a?: string } }) {
  return <ul data-a={props.o.a}>{props.rows.map(r => <li key={r.id}>{r.note}</li>)}</ul>
}
`)
    expect(template).toContain('r[:id]')
    expect(template).toContain('bf.get(r, :note)')
    expect(template).toContain('bf.get(v[:o], :a)')
  })

  test('String() / Number() are JS ToString / ToNumber; unproven `-` / `*` take the helpers', () => {
    const { template } = compileAndGenerate(`
export function C(props: { v?: number | null; n: number }) {
  return <p data-s={String(props.v)} data-n={Number(props.v)} data-d={props.v - 1} data-m={props.v * props.n} data-p={props.n - 1}>x</p>
}
`)
    expect(template).toContain('bf.to_string(v[:v])')
    expect(template).toContain('bf.to_number(v[:v])')
    expect(template).toContain('bf.sub(v[:v], 1)')
    expect(template).toContain('bf.mul(v[:v], v[:n])')
    expect(template).toContain('(v[:n] - 1)')
  })
})

describe('ErbAdapter - children fallback read diagnostics', () => {
  /** Error codes a compile of `body` inside a component reading `props.children` and `props.items` reports. */
  function errorCodes(body: string): string[] {
    const source = `export function C(props: { children?: unknown; items: number[] }) {\n  ${body}\n}\n`
    const result = compileJSX(source, 'C.tsx', { adapter: new ErbAdapter() })
    return [...new Set(result.errors.filter(e => e.severity === 'error').map(e => e.code))]
  }

  const unsupported = ['!props.items.fill(0)', '!!props.items.fill(0)', 'props.items.fill(0).length > 0', "props.items.fill(0).join(',')"]
  for (const op of ['??', '||']) {
    for (const fallback of unsupported) {
      test(`an unsupported fallback \`children ${op} ${fallback}\` is refused, read directly or through a const`, () => {
        expect(errorCodes(`return <p>{props.children ${op} ${fallback}}</p>`)).toEqual(['BF101'])
        expect(errorCodes(`const label = props.children ${op} ${fallback}\n  return <p>{label}</p>`)).toEqual(['BF101'])
      })
    }
    test(`a supported boolean fallback \`children ${op} false\` compiles clean`, () => {
      expect(errorCodes(`return <p>{props.children ${op} false}</p>`)).toEqual([])
      expect(errorCodes(`const label = props.children ${op} false\n  return <p>{label}</p>`)).toEqual([])
    })
  }
})

describe('ErbAdapter - children forwarded by a wrapper', () => {
  // `Forward` hands its children on as an attribute, `Spread` in `{...props}`.
  const components = {
    './box.tsx': `
export function Box(props: { children?: any }) { return <p>{props.children}</p> }
export function Forward(props: { children?: any }) { return <Box children={props.children} /> }
export function Spread(props: { children?: any }) { return <Box {...props} /> }
`,
  }

  for (const wrapper of ['Forward', 'Spread']) {
    test(`${wrapper}: a string stays text and JSX children stay markup, through two hops`, async () => {
      const source = `
import { Forward, Spread } from './box'
export function Root({ s }: { s: string }) {
  return <div><${wrapper} children={s} /><${wrapper}><i>1</i></${wrapper}><Spread><Forward><i>2</i></Forward></Spread></div>
}
`
      let html: string
      try {
        html = await renderErbComponent({ source, adapter: new ErbAdapter(), props: { s: '<b>x</b> & y' }, components })
      } catch (err) {
        if (err instanceof ErbNotAvailableError) {
          console.log(`Skipping: ${err.message}`)
          return
        }
        throw err
      }
      const bodies = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(m => m[1])
      expect(bodies[0]).toBe('&lt;b&gt;x&lt;/b&gt; &amp; y')
      expect(bodies[1]).toBe('<i>1</i>')
      expect(html).toContain('<i>2</i>')
      expect(html).not.toContain('&lt;i&gt;')
    })
  }
})

// =============================================================================
// Server components stay on the server (#4100)
// =============================================================================

describe('ErbAdapter - server components (#4100)', () => {
  test('a no-directive component is no root, serializes nothing, and renders children with render_from_server', () => {
    const { template } = compileAndGenerate(`
      import { Avatar } from './avatar'
      export function Profile({ token, name }: { token: string; name: string }) {
        return <section data-sig={token.length}><Avatar name={name} /></section>
      }
    `)
    // `hydration_attrs(false)`: the host link only, and only under a client parent.
    expect(template).toContain('bf-s="<%= bf.scope_attr %>" <%= bf.hydration_attrs(false) %>')
    expect(template).not.toContain('<%= bf.hydration_attrs %>')
    expect(template).not.toContain('bf.props_attr')
    expect(template).not.toContain('bf.client_root(')
    expect(template).toContain("bf.render_from_server('avatar'")
  })

  test('a fragment-rooted no-directive component asks for its scope id alone', () => {
    const { template } = compileAndGenerate(`
      export function Row({ token, name }: { token: string; name: string }) {
        return <><dt data-sig={token.length}>name</dt><dd>{name}</dd></>
      }
    `)
    expect(template).toContain('<%= bf.scope_comment(false) %>')
    expect(template).not.toContain('<%= bf.scope_comment %>')
  })

  test('a no-directive component registers no client module of its own', () => {
    // The default compile path (no `scriptAssets`): `<Name>.client.js` is
    // not built for a server component, so nothing registers it.
    const { template } = compileAndGenerate(`
      import { Avatar } from './avatar'
      export function Profile({ name }: { name: string }) {
        return <section title={name}><Avatar name={name} /></section>
      }
    `)
    expect(template).not.toContain('register_script')
  })

  test('a "use client" component starts with client_root and keeps render_child', () => {
    const { template } = compileAndGenerate(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { Avatar } from './avatar'
      export function Panel({ name }: { name: string }) {
        const [open, setOpen] = createSignal(false)
        return <div onClick={() => setOpen(!open())}><Avatar name={name} /></div>
      }
    `)
    expect(template).toContain("<%- bf.client_root('Panel') -%>")
    expect(template).toContain('<%= bf.hydration_attrs %> <%= bf.props_attr %>')
    expect(template).toContain("bf.render_child('avatar'")
    expect(template).not.toContain('render_from_server')
  })
})

// A server component computes a prop that is not finite and passes it to a
// client child. The child's `bf-p` is `JSON.stringify` of its props, where a
// non-finite number is `null`; Ruby's `JSON.generate` raises on one, which
// aborted the whole page render. Compiled TSX through real Ruby.
describe('ErbAdapter - a non-finite prop from a server component (#4100)', () => {
  const components = {
    './metric.tsx': `
'use client'
export function Metric({ ratio }: { ratio: number }) {
  return <output>{String(ratio)}</output>
}
`,
    './pair.tsx': `
'use client'
export function Pair({ ratio }: { ratio: number }) {
  return <><dt>ratio</dt><dd>{String(ratio)}</dd></>
}
`,
  }
  const source = `
import { Metric } from './metric'
import { Pair } from './pair'
export function Report({ denominator }: { denominator: number }) {
  return <section><Metric ratio={1 / denominator} /><Pair ratio={0 / denominator} /></section>
}
`

  test('the child renders the number and serializes null', async () => {
    let html: string
    try {
      html = await renderErbComponent({ source, adapter: new ErbAdapter(), props: { denominator: 0 }, components })
    } catch (err) {
      if (err instanceof ErbNotAvailableError) {
        console.log(`Skipping: ${err.message}`)
        return
      }
      throw err
    }
    // SSR keeps the real values.
    expect(html).toContain('<!--bf:s0-->Infinity<!--/--></output>')
    expect(html).toContain('<!--bf:s0-->NaN<!--/--></dd>')
    // Element root: bf-p. Fragment root: the scope comment's JSON.
    expect(html).toContain(`bf-p='{&#34;ratio&#34;:null}'`)
    expect(html).toMatch(/<!--bf-scope:Pair_[^|]+\|\{"ratio":null\}-->/)
  })
})
